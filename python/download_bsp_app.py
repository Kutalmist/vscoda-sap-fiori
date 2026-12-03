#!/usr/bin/env python3
"""Download a deployed Z* BSP/UI5 application from SAP and migrate it into an
SAP Fiori tools (BAS-like) project - or migrate an already local project.

Used by the Kuti Sap VS Code extension:
  * "ADT ile Indir" button   -> download mode (--name ... --out ...)
  * "Git'ten Proje Cek"      -> migrate-only mode (--migrate-dir <cloned folder>)

Download: SAP does not expose a "give me the whole app as one zip" endpoint for
a UI5 BSP repository app. The ADT filestore feed (/sap/bc/adt/filestore/ui5-bsp)
only exposes a folder/file tree as an Atom feed that is walked recursively,
downloading each file's bytes individually (same as Web IDE's export).

Migration (what SAP Fiori tools' "Migrate Project" wizard / BAS gives you):
  * all app files under webapp/ (flat Neo / SE38 exports are moved in)
  * un-minified sources restored from the deployed *-dbg.* files
  * stale build / Neo artefacts removed (Component-preload.js, neo-app.json,
    resources.json, .Ui5Repository*, sourcemaps, cachebuster info) - a stale
    Component-preload.js would otherwise be loaded instead of the edited sources
  * package.json, ui5.yaml (fiori-tools-proxy -> backend, UI5 version of the
    backend), ui5-local.yaml (mockserver from manifest localUri), ui5-deploy.yaml
    (deploy-to-abap -> ADT system, ABAP package + transport auto-detected),
    webapp/index.html, webapp/test/flpSandbox.html, .env.example, .gitignore

Prints EXACTLY one JSON line to stdout:
  {"ok": true, "app": "ZFOO", "folder": "...", "zip": "...", "file_count": N, ...}
  {"ok": false, "error": "..."}

Exit codes: 0 success, 1 failure.

IMPORTANT: the .conn_adt file is looked up via --cwd (Kuti Sap passes the
configured kutiSap.connAdtDir / %USERPROFILE%), not this scripts folder.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from urllib.parse import quote, urlsplit, parse_qs

script_dir = Path(__file__).parent
sys.path.insert(0, str(script_dir))

# Working directory MUST be set before importing sap_client (it reads .conn_adt
# at import time via sap_adt_lib).
from sap_adt_lib import set_explicit_working_dir

ATOM_NS = {'atom': 'http://www.w3.org/2005/Atom'}
DEFAULT_UI5_VERSION = '1.120.0'

# Files that must never survive into a Fiori tools project: Neo / Web IDE
# descriptors, ABAP repository upload metadata and build output (a stale
# Component-preload.js is loaded by UI5 *instead of* the edited sources).
STALE_FILE_NAMES = {
    'Component-preload.js', 'library-preload.js', 'library-preload.json',
    'neo-app.json', 'resources.json', 'sap-ui-cachebuster-info.json',
    'manifest-bundle.zip', '.Ui5RepositoryAppSetup', '.Ui5RepositoryTextFiles',
    '.Ui5RepositoryIgnore', '.Ui5RepositoryBinaryFiles',
    '.Ui5RepositoryUploadParameters', '.project.json', '.user.project.json',
}

# Root entries that stay at project root when a flat project is moved into webapp/
ROOT_KEEP = {
    '.git', '.gitignore', '.gitattributes', 'node_modules', '.vscode', '.che',
    'package.json', 'package-lock.json', 'ui5.yaml', 'ui5-local.yaml',
    'ui5-deploy.yaml', 'ui5-mock.yaml', '.env', '.env.example', 'README.md',
    'readme.md', 'dist', 'webapp', 'archive.zip', '.eslintrc', '.eslintrc.json',
}


# --------------------------------------------------------------------------
# ADT filestore download
# --------------------------------------------------------------------------

def _filestore_url(base_url: str, full_path: str) -> str:
    return f"{base_url}/sap/bc/adt/filestore/ui5-bsp/objects/{quote(full_path, safe='')}/content"


def _list_entries(session, base_url, full_path):
    """GET the atom feed for a folder. Each <atom:title> is the FULL path from the
    filestore root (already includes the app name). Returns [(full_path, is_folder)]."""
    url = _filestore_url(base_url, full_path)
    resp = session.get(url, headers={'Accept': 'application/atom+xml'}, timeout=60)
    resp.raise_for_status()
    root = ET.fromstring(resp.content)
    entries = []
    for entry in root.findall('atom:entry', ATOM_NS):
        title_el = entry.find('atom:title', ATOM_NS)
        category_el = entry.find('atom:category', ATOM_NS)
        title = (title_el.text or '').strip() if title_el is not None else ''
        term = category_el.get('term', '') if category_el is not None else ''
        if not title or title == full_path:
            # self-referencing entries would recurse forever
            continue
        entries.append((title, term.lower() == 'folder'))
    return entries


def _download_file(session, base_url, full_path, dest_file: Path):
    url = _filestore_url(base_url, full_path)
    resp = session.get(url, headers={'Accept': '*/*'}, timeout=60)
    resp.raise_for_status()
    dest_file.parent.mkdir(parents=True, exist_ok=True)
    dest_file.write_bytes(resp.content)


def _walk(session, base_url, app_name, current_path, local_dir: Path, counter: list, seen: set,
          skip_maps: bool = True, skip_dbg: bool = False):
    """local_dir is always the app's ROOT local folder: each entry title is the
    FULL path from the filestore root, so (title minus app_name) is the
    destination relative to local_dir at any depth.

    *-dbg.* files are the un-minified sources the UI5 build deployed next to the
    minified ones; they are downloaded by default and later restored over the
    minified files (see _restore_dbg_sources). *.map files are never useful."""
    if current_path in seen:
        return
    seen.add(current_path)
    for title, is_folder in _list_entries(session, base_url, current_path):
        rel = title[len(app_name):].lstrip('/') if title.startswith(app_name) else title
        if is_folder:
            _walk(session, base_url, app_name, title, local_dir, counter, seen, skip_maps, skip_dbg)
        else:
            name = Path(title).name
            if skip_maps and name.endswith('.map'):
                continue
            if skip_dbg and '-dbg.' in name:
                continue
            _download_file(session, base_url, title, local_dir / Path(rel))
            counter[0] += 1


# --------------------------------------------------------------------------
# Migration helpers (no SAP connection needed)
# --------------------------------------------------------------------------

def _read_manifest(webapp_dir: Path) -> dict:
    manifest_path = webapp_dir / 'manifest.json'
    if manifest_path.is_file():
        try:
            return json.loads(manifest_path.read_text(encoding='utf-8-sig'))
        except Exception:
            pass
    return {}


def _flatten_into_webapp(project_dir: Path) -> bool:
    """Move a flat (Neo / SE38 export) project's app files into webapp/.
    Returns True when something was moved."""
    webapp_dir = project_dir / 'webapp'
    if (webapp_dir / 'manifest.json').is_file():
        return False
    if not (project_dir / 'manifest.json').is_file():
        return False
    webapp_dir.mkdir(exist_ok=True)
    for entry in list(project_dir.iterdir()):
        if entry.name in ROOT_KEEP or entry.name in STALE_FILE_NAMES:
            continue
        shutil.move(str(entry), str(webapp_dir / entry.name))
    return True


def _restore_dbg_sources(webapp_dir: Path) -> int:
    """Replace minified files with their deployed *-dbg.* counterpart
    (Foo-dbg.controller.js -> Foo.controller.js) and drop the -dbg copy."""
    restored = 0
    for dbg in sorted(webapp_dir.rglob('*-dbg.*')):
        if not dbg.is_file() or 'node_modules' in dbg.parts:
            continue
        target = dbg.with_name(dbg.name.replace('-dbg.', '.', 1))
        dbg.replace(target)
        restored += 1
    return restored


def _cleanup_stale_files(*dirs: Path) -> list:
    removed = []
    for base in dirs:
        if not base.is_dir():
            continue
        for f in list(base.rglob('*')):
            if 'node_modules' in f.parts or '.git' in f.parts or not f.is_file():
                continue
            if f.name in STALE_FILE_NAMES or f.name.endswith('.js.map') or f.name.endswith('.css.map'):
                try:
                    removed.append(str(f.relative_to(base)).replace('\\', '/'))
                    f.unlink()
                except OSError:
                    pass
    return removed


def _ui5_project_name(app_name: str, manifest: dict) -> str:
    """UI5 Tooling metadata.name: lowercase alnum/dash/underscore/period only."""
    app_id = ((manifest.get('sap.app') or {}).get('id') or '').strip()
    name = (app_id or app_name).lower()
    return re.sub(r'[^a-z0-9._-]', '-', name)


def _manifest_app_id(manifest: dict, app_name: str) -> str:
    return ((manifest.get('sap.app') or {}).get('id') or '').strip() or app_name


def _manifest_title(manifest: dict, webapp_dir: Path, fallback: str) -> str:
    """Resolve {{appTitle}} from i18n, else fallback."""
    title = ((manifest.get('sap.app') or {}).get('title') or '').strip()
    m = re.fullmatch(r'\{\{(.+)\}\}', title)
    if m:
        for i18n in ('i18n/i18n.properties', 'i18n/i18n_tr.properties', 'i18n/i18n_en.properties'):
            p = webapp_dir / i18n
            if p.is_file():
                for line in p.read_text(encoding='utf-8', errors='ignore').splitlines():
                    if line.strip().startswith(m.group(1) + '='):
                        return line.split('=', 1)[1].strip() or fallback
        return fallback
    return title or fallback


def _ui5_libs(manifest: dict) -> list:
    libs = (((manifest.get('sap.ui5') or {}).get('dependencies') or {}).get('libs') or {})
    names = [n for n in libs.keys() if n.startswith('sap.')]
    for base in ('sap.m', 'sap.ui.core'):
        if base not in names:
            names.insert(0, base)
    return names


def _mock_services(manifest: dict) -> list:
    """OData data sources with a local metadata file, for sap-fe-mockserver."""
    services = []
    for ds in ((manifest.get('sap.app') or {}).get('dataSources') or {}).values():
        if (ds.get('type') or 'OData') != 'OData':
            continue
        uri = (ds.get('uri') or '').strip()
        local_uri = ((ds.get('settings') or {}).get('localUri') or '').strip()
        if not uri or not local_uri or not uri.startswith('/'):
            continue
        local_dir = str(Path(local_uri).parent).replace('\\', '/')
        services.append({
            'urlPath': uri.rstrip('/'),
            'metadataPath': f'./webapp/{local_uri}',
            'mockdataPath': f'./webapp/{local_dir}/data' if local_dir != '.' else './webapp/localService/data',
        })
    return services


def _flp_intent(webapp_dir: Path, manifest: dict):
    """Intent (SemanticObject-action) used by test/flpSandbox.html."""
    sandbox = webapp_dir / 'test' / 'flpSandbox.html'
    if sandbox.is_file():
        text = sandbox.read_text(encoding='utf-8', errors='ignore')
        m = re.search(r'applications\s*:\s*\{\s*["\']([A-Za-z0-9_]+-[A-Za-z0-9_]+)["\']', text)
        if m:
            return m.group(1)
    inbounds = (((manifest.get('sap.app') or {}).get('crossNavigation') or {}).get('inbounds') or {})
    for ib in inbounds.values():
        if ib.get('semanticObject') and ib.get('action'):
            return f"{ib['semanticObject']}-{ib['action']}"
    return 'app-preview'


def _write_flp_sandbox(webapp_dir: Path, app_id: str, title: str, libs: list, intent: str) -> bool:
    sandbox = webapp_dir / 'test' / 'flpSandbox.html'
    if sandbox.is_file():
        return False
    sandbox.parent.mkdir(parents=True, exist_ok=True)
    so, action = intent.split('-', 1)
    sandbox.write_text(f'''<!DOCTYPE html>
<html>
<head>
	<meta charset="utf-8">
	<meta name="viewport" content="width=device-width, initial-scale=1.0">
	<title>{title} - FLP Sandbox</title>
	<script>
		window["sap-ushell-config"] = {{
			defaultRenderer: "fiori2",
			renderers: {{ fiori2: {{ componentData: {{ config: {{ search: "hidden" }} }} }} }},
			applications: {{
				"{so}-{action}": {{
					title: {json.dumps(title)},
					additionalInformation: "SAPUI5.Component={app_id}",
					applicationType: "URL",
					url: "../"
				}}
			}}
		}};
	</script>
	<script src="../test-resources/sap/ushell/bootstrap/sandbox.js" id="sap-ushell-bootstrap"></script>
	<script id="sap-ui-bootstrap"
		src="../resources/sap-ui-core.js"
		data-sap-ui-libs="{', '.join(libs)}"
		data-sap-ui-async="true"
		data-sap-ui-preload="async"
		data-sap-ui-theme="sap_horizon"
		data-sap-ui-compatVersion="edge"
		data-sap-ui-resourceroots='{{"{app_id}": "../"}}'
		data-sap-ui-frameOptions="allow">
	</script>
	<script>
		sap.ui.getCore().attachInit(function () {{
			sap.ushell.Container.createRenderer().placeAt("content");
		}});
	</script>
</head>
<body class="sapUiBody" id="content"></body>
</html>
''', encoding='utf-8')
    return True


def _write_index_html(webapp_dir: Path, app_id: str, title: str) -> bool:
    """Standalone (FLP-less) preview bootstrap - only if the app has none."""
    index = webapp_dir / 'index.html'
    if index.is_file():
        return False
    index.write_text(
        '<!DOCTYPE html>\n<html>\n<head>\n'
        '  <meta charset="UTF-8">\n'
        '  <meta name="viewport" content="width=device-width, initial-scale=1.0">\n'
        f'  <title>{title}</title>\n'
        '  <script id="sap-ui-bootstrap" src="resources/sap-ui-core.js"\n'
        '    data-sap-ui-theme="sap_horizon"\n'
        f'    data-sap-ui-resourceroots=\'{{"{app_id}": "./"}}\'\n'
        '    data-sap-ui-oninit="module:sap/ui/core/ComponentSupport"\n'
        '    data-sap-ui-compatVersion="edge" data-sap-ui-async="true"\n'
        '    data-sap-ui-frameOptions="trusted">\n'
        '  </script>\n</head>\n'
        '<body class="sapUiBody sapUiSizeCompact" id="content">\n'
        f'  <div data-sap-ui-component data-name="{app_id}" data-id="container" '
        f'data-settings=\'{{"id" : "{app_id}"}}\' data-handle-validation="true"></div>\n'
        '</body>\n</html>\n', encoding='utf-8')
    return True


def _backend_from_url(url: str):
    """(scheme://host:port, sap-client) from any Fiori/Launchpad/ADT URL."""
    url = (url or '').strip()
    if not url:
        return None, None
    if '://' not in url:
        url = f'https://{url}'
    parts = urlsplit(url)
    if not parts.netloc:
        return None, None
    client = None
    qs = parse_qs(parts.query)
    if qs.get('sap-client'):
        client = qs['sap-client'][0].strip()
    return f'{parts.scheme}://{parts.netloc}', client


def _detect_ui5_version(backend_urls: list, verify) -> str:
    """UI5 version actually running on the backend (bootstrap_info.json is a
    public endpoint), checked against the ui5.sap.com CDN the proxy serves from."""
    try:
        import requests
    except Exception:
        return DEFAULT_UI5_VERSION
    version = None
    for base in [u for u in backend_urls if u]:
        try:
            r = requests.get(f'{base}/sap/public/bc/ui5_ui5/bootstrap_info.json', timeout=15, verify=verify)
            if r.status_code == 200:
                version = (r.json() or {}).get('Version')
                if version:
                    break
        except Exception:
            continue
    if not version:
        return DEFAULT_UI5_VERSION
    try:
        r = requests.head(f'https://ui5.sap.com/{version}/resources/sap-ui-core.js', timeout=15)
        if r.status_code >= 400:
            return DEFAULT_UI5_VERSION
    except Exception:
        pass  # CDN not reachable from here - trust the backend version
    return version


# --------------------------------------------------------------------------
# SAP lookups (package / existing transport) - all read-only
# --------------------------------------------------------------------------

def _find_abap_package(adt, app_name: str):
    try:
        xml_text = adt.search_objects(app_name, max_results=20, object_type='WAPA')
        root = ET.fromstring(xml_text)
        for el in root.iter():
            attrs = {k.split('}')[-1]: v for k, v in el.attrib.items()}
            if (attrs.get('name') or '').upper() == app_name and attrs.get('packageName'):
                return attrs['packageName']
    except Exception:
        pass
    return None


def _datapreview_rows(xml_text: str) -> list:
    """Parse ADT freestyle data preview XML into a list of {COLUMN: value}."""
    root = ET.fromstring(xml_text)
    columns = []
    for col in root.iter():
        if col.tag.split('}')[-1] != 'columns':
            continue
        name = None
        values = []
        for el in col.iter():
            local = el.tag.split('}')[-1]
            if local == 'metadata':
                name = next((v for k, v in el.attrib.items() if k.split('}')[-1] == 'name'), None)
            elif local == 'data':
                values.append((el.text or '').strip())
        if name:
            columns.append((name.upper(), values))
    if not columns:
        return []
    count = max(len(v) for _, v in columns)
    return [{n: (v[i] if i < len(v) else '') for n, v in columns} for i in range(count)]


def _find_open_transport(adt, app_name: str):
    """Open (modifiable) request that already contains R3TR WAPA <app>."""
    try:
        e071 = _datapreview_rows(adt.run_query(
            "SELECT TRKORR FROM E071 WHERE PGMID = 'R3TR' AND OBJECT = 'WAPA' "
            f"AND OBJ_NAME = '{app_name}'", row_number=50))
        numbers = sorted({r.get('TRKORR') for r in e071 if r.get('TRKORR')})
        if not numbers:
            return None
        in_list = ', '.join(f"'{n}'" for n in numbers)
        e070 = _datapreview_rows(adt.run_query(
            "SELECT TRKORR, STRKORR, TRSTATUS, AS4USER FROM E070 "
            f"WHERE TRKORR IN ( {in_list} ) AND TRSTATUS = 'D'", row_number=50))
        requests = sorted({(r.get('STRKORR') or r.get('TRKORR')) for r in e070 if r.get('TRKORR')}, reverse=True)
        if not requests:
            return None
        in_list = ', '.join(f"'{n}'" for n in requests)
        parents = _datapreview_rows(adt.run_query(
            "SELECT TRKORR, AS4USER FROM E070 "
            f"WHERE TRKORR IN ( {in_list} ) AND TRSTATUS = 'D'", row_number=50))
        open_reqs = sorted({r.get('TRKORR') for r in parents if r.get('TRKORR')}, reverse=True)
        if not open_reqs:
            return None
        number = open_reqs[0]
        owner = next((r.get('AS4USER') for r in parents if r.get('TRKORR') == number), '')
        desc = ''
        try:
            texts = _datapreview_rows(adt.run_query(
                f"SELECT AS4TEXT FROM E07T WHERE TRKORR = '{number}'", row_number=1))
            desc = texts[0].get('AS4TEXT', '') if texts else ''
        except Exception:
            pass
        return {'number': number, 'owner': owner, 'description': desc}
    except Exception:
        return None


# --------------------------------------------------------------------------
# Scaffold
# --------------------------------------------------------------------------

def _yaml_header(project_name: str) -> str:
    return (
        '# yaml-language-server: $schema=https://sap.github.io/ui5-tooling/schema/ui5.yaml.json\n'
        'specVersion: "4.0"\n'
        'metadata:\n'
        f'  name: {project_name}\n'
        'type: application\n'
    )


def _write_if_absent(path: Path, content: str, overwrite: bool) -> bool:
    if path.exists() and not overwrite:
        return False
    path.write_text(content, encoding='utf-8')
    return True


def _write_scaffold(project_dir: Path, webapp_dir: Path, app_name: str, *,
                    transport=None, proxy_url=None, proxy_client=None,
                    deploy_url=None, deploy_client=None, deploy_user=None,
                    abap_package=None, ui5_version=DEFAULT_UI5_VERSION,
                    deploy_ignore_cert=True, overwrite=True) -> dict:
    manifest = _read_manifest(webapp_dir)
    project_name = _ui5_project_name(app_name, manifest)
    app_id = _manifest_app_id(manifest, app_name)
    title = _manifest_title(manifest, webapp_dir, app_id)
    intent = _flp_intent(webapp_dir, manifest)
    mocks = _mock_services(manifest)
    written = []

    if _write_index_html(webapp_dir, app_id, title):
        written.append('webapp/index.html')
    if _write_flp_sandbox(webapp_dir, app_id, title, _ui5_libs(manifest), intent):
        written.append('webapp/test/flpSandbox.html')

    flp_open = f'test/flpSandbox.html?sap-ui-xx-viewCache=false#{intent}'
    dev_deps = {
        '@sap/ux-ui5-tooling': '1',
        '@ui5/cli': '^4',
        'rimraf': '^5',
    }
    if mocks:
        dev_deps['@sap-ux/ui5-middleware-fe-mockserver'] = '2'
    package_json = {
        'name': project_name.replace('.', '-').replace('_', '-'),
        'version': ((manifest.get('sap.app') or {}).get('applicationVersion') or {}).get('version', '1.0.0'),
        'description': title,
        'private': True,
        'sapux': True,
        'keywords': ['ui5', 'openui5', 'sapui5'],
        'main': 'webapp/index.html',
        'scripts': {
            'start': f'fiori run --open "{flp_open}"',
            'start-local': f'fiori run --config ./ui5-local.yaml --open "{flp_open}"',
            'start-noflp': 'fiori run --open "index.html?sap-ui-xx-viewCache=false"',
            'build': 'ui5 build --config=ui5.yaml --clean-dest --dest dist',
            'deploy': 'npm run build && fiori deploy --config ui5-deploy.yaml && rimraf archive.zip',
            'deploy-test': 'npm run build && fiori deploy --config ui5-deploy.yaml --testMode true',
            'undeploy': 'fiori undeploy --config ui5-deploy.yaml',
            'deploy-config': 'fiori add deploy-config',
        },
        'devDependencies': dev_deps,
    }
    if _write_if_absent(project_dir / 'package.json', json.dumps(package_json, indent=2, ensure_ascii=False) + '\n', overwrite):
        written.append('package.json')

    header = _yaml_header(project_name)
    ui5_block = (
        '        ui5:\n'
        '          path:\n'
        '            - /resources\n'
        '            - /test-resources\n'
        '          url: https://ui5.sap.com\n'
        f'          version: "{ui5_version}"\n'
    )
    appreload = (
        '    - name: fiori-tools-appreload\n'
        '      afterMiddleware: compression\n'
        '      configuration:\n'
        '        port: 35729\n'
        '        path: webapp\n'
        '        delay: 300\n'
    )
    backend_block = ''
    if proxy_url:
        backend_block = (
            '        backend:\n'
            '          - path: /sap\n'
            f'            url: {proxy_url}\n'
            + (f'            client: "{proxy_client}"\n' if proxy_client else '')
        )
    ui5_yaml = (
        header
        + 'server:\n'
        '  customMiddleware:\n'
        '    - name: fiori-tools-proxy\n'
        '      afterMiddleware: compression\n'
        '      configuration:\n'
        '        # local dev only: corporate SSL inspection breaks Node cert checks\n'
        '        ignoreCertError: true\n'
        + ui5_block + backend_block + appreload
    )
    if _write_if_absent(project_dir / 'ui5.yaml', ui5_yaml, overwrite):
        written.append('ui5.yaml')

    mock_block = ''
    if mocks:
        mock_block = (
            '    - name: sap-fe-mockserver\n'
            '      beforeMiddleware: csp\n'
            '      configuration:\n'
            '        mountPath: /\n'
            '        services:\n'
        )
        for svc in mocks:
            mock_block += (
                f'          - urlPath: {svc["urlPath"]}\n'
                f'            metadataPath: {svc["metadataPath"]}\n'
                f'            mockdataPath: {svc["mockdataPath"]}\n'
                '            generateMockData: true\n'
            )
    ui5_local_yaml = (
        header
        + '# Offline: UI5 from CDN, OData from local metadata (sap-fe-mockserver)\n'
        'server:\n'
        '  customMiddleware:\n'
        '    - name: fiori-tools-proxy\n'
        '      afterMiddleware: compression\n'
        '      configuration:\n'
        '        ignoreCertError: true\n'
        + ui5_block + appreload + mock_block
    )
    if _write_if_absent(project_dir / 'ui5-local.yaml', ui5_local_yaml, overwrite):
        written.append('ui5-local.yaml')

    transport_line = (
        f'          transport: {transport}\n' if transport
        else '          transport: REPLACE_WITH_TRANSPORT   # Kuti Sap "Workbench Request"\n'
    )
    ui5_deploy_yaml = (
        header
        + '# Deploy target = the ADT system the app was downloaded from (where the\n'
        '# transport lives), NOT the Fiori URL used for local preview.\n'
        'builder:\n'
        '  resources:\n'
        '    excludes:\n'
        '      - /test/**\n'
        '      - /localService/**\n'
        '  customTasks:\n'
        '    - name: deploy-to-abap\n'
        '      afterTask: generateCachebusterInfo\n'
        '      configuration:\n'
        f'        ignoreCertError: {"true" if deploy_ignore_cert else "false"}\n'
        '        target:\n'
        f'          url: {deploy_url or "https://<host>:<port>"}\n'
        f'          client: "{deploy_client or "100"}"\n'
        '        credentials:\n'
        '          username: env:UI5_DEPLOY_USER\n'
        '          password: env:UI5_DEPLOY_PASSWORD\n'
        '        app:\n'
        f'          name: {app_name}\n'
        f'          description: {json.dumps(title, ensure_ascii=False)}\n'
        f'          package: {abap_package or "REPLACE_WITH_ABAP_PACKAGE"}\n'
        + transport_line
        + '        exclude:\n'
        '          - /test/\n'
        '          - /localService/\n'
    )
    if _write_if_absent(project_dir / 'ui5-deploy.yaml', ui5_deploy_yaml, overwrite):
        written.append('ui5-deploy.yaml')

    (project_dir / '.env.example').write_text(
        '# Copy to ".env" (never commit it) before "npm run deploy".\n'
        f'UI5_DEPLOY_USER={deploy_user or "<sap-user>"}\n'
        'UI5_DEPLOY_PASSWORD=<sap-password>\n', encoding='utf-8')

    gitignore = project_dir / '.gitignore'
    lines = gitignore.read_text(encoding='utf-8').splitlines() if gitignore.is_file() else []
    for entry in ('node_modules/', 'dist/', '.env', 'archive.zip'):
        if entry not in lines:
            lines.append(entry)
    gitignore.write_text('\n'.join(lines) + '\n', encoding='utf-8')

    # Stale lock from an older tooling setup would pin old/broken versions
    lock = project_dir / 'package-lock.json'
    if 'package.json' in written and lock.is_file():
        lock.unlink()

    _write_vscode_autostart(project_dir, app_name)
    return {'intent': intent, 'written': written, 'app_id': app_id, 'mock_services': len(mocks)}


def _write_vscode_autostart(local_dir: Path, app_name: str) -> None:
    """.vscode/tasks.json: aXet.code analysis on folder open (+ handy npm tasks)."""
    vscode_dir = local_dir / '.vscode'
    vscode_dir.mkdir(exist_ok=True)

    analyze_prompt = (
        f"Bu indirilen SAP UI5 BSP uygulamasini ({app_name}) analiz et: manifest.json, "
        "Component.js ve controller/view dosyalarina bak; uygulamanin ne yaptigini, "
        "kullandigi OData servis(ler)ini ve genel klasor yapisini kisaca ozetle."
    )
    tasks_json = {
        'version': '2.0.0',
        'tasks': [
            {
                'label': 'aXet.code: Analiz + Baslat',
                'type': 'shell',
                'command': f'axet-code run "{analyze_prompt}" && axet-code',
                'presentation': {'reveal': 'always', 'panel': 'dedicated', 'clear': False, 'focus': True},
                'runOptions': {'runOn': 'folderOpen'},
                'problemMatcher': [],
            },
            {'label': 'Fiori: Start (backend)', 'type': 'npm', 'script': 'start', 'problemMatcher': []},
            {'label': 'Fiori: Start (mock)', 'type': 'npm', 'script': 'start-local', 'problemMatcher': []},
            {'label': 'Fiori: Deploy', 'type': 'npm', 'script': 'deploy', 'problemMatcher': []},
        ],
    }
    (vscode_dir / 'tasks.json').write_text(json.dumps(tasks_json, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')

    settings_path = vscode_dir / 'settings.json'
    settings = {}
    if settings_path.exists():
        try:
            settings = json.loads(settings_path.read_text(encoding='utf-8'))
        except Exception:
            settings = {}
    settings['task.allowAutomaticTasks'] = 'on'
    settings_path.write_text(json.dumps(settings, indent=2) + '\n', encoding='utf-8')


# --------------------------------------------------------------------------
# git
# --------------------------------------------------------------------------

def _run_git(local_dir: Path, args: list) -> subprocess.CompletedProcess:
    return subprocess.run(['git'] + args, cwd=str(local_dir), capture_output=True, text=True, timeout=60)


def _git_push(local_dir: Path, remote_url: str) -> dict:
    """Init/commit/push the folder to the user-supplied remote (auth must already
    be configured on this machine)."""
    remote_url = (remote_url or '').strip()
    if not remote_url:
        return {'ok': False, 'error': 'git_remote_required'}

    if not (local_dir / '.git').exists():
        init = _run_git(local_dir, ['init'])
        if init.returncode != 0:
            return {'ok': False, 'error': 'git_init_failed', 'detail': init.stderr.strip()}
        _run_git(local_dir, ['checkout', '-B', 'main'])

    _run_git(local_dir, ['add', '-A'])
    commit = _run_git(local_dir, ['commit', '-m', 'Initial commit: downloaded via Kuti Sap'])
    if commit.returncode != 0 and 'nothing to commit' not in (commit.stdout + commit.stderr):
        return {'ok': False, 'error': 'git_commit_failed', 'detail': commit.stderr.strip()}

    remotes = _run_git(local_dir, ['remote']).stdout.split()
    if 'origin' in remotes:
        r = _run_git(local_dir, ['remote', 'set-url', 'origin', remote_url])
        if r.returncode != 0:
            return {'ok': False, 'error': 'git_remote_set_url_failed', 'detail': r.stderr.strip()}
    else:
        r = _run_git(local_dir, ['remote', 'add', 'origin', remote_url])
        if r.returncode != 0:
            return {'ok': False, 'error': 'git_remote_add_failed', 'detail': r.stderr.strip()}

    branch = _run_git(local_dir, ['rev-parse', '--abbrev-ref', 'HEAD']).stdout.strip() or 'main'
    push = _run_git(local_dir, ['push', '-u', 'origin', branch])
    if push.returncode != 0:
        return {'ok': False, 'error': 'git_push_failed', 'detail': (push.stderr or push.stdout).strip()}
    return {'ok': True, 'remote': remote_url, 'branch': branch}


# --------------------------------------------------------------------------
# main
# --------------------------------------------------------------------------

def _try_sap_client():
    from sap_client import SAPClient
    status = SAPClient.check_sap_config()
    if not status.get('configured'):
        return None, status
    return SAPClient(), status


def _bsp_name_from_project(project_dir: Path, webapp_dir: Path) -> str:
    """BSP name for a cloned project: existing ui5-deploy.yaml, else manifest
    sap.platform.abap.uri (/sap/bc/ui5_ui5/sap/<name>), else folder name."""
    deploy = project_dir / 'ui5-deploy.yaml'
    if deploy.is_file():
        m = re.search(r'^\s*name:\s*([A-Za-z0-9_/]+)\s*$', deploy.read_text(encoding='utf-8', errors='ignore').split('app:', 1)[-1], re.M)
        if m:
            return m.group(1).upper()
    uri = ((_read_manifest(webapp_dir).get('sap.platform.abap') or {}).get('uri') or '')
    if uri:
        return uri.rstrip('/').rsplit('/', 1)[-1].upper()
    return re.sub(r'_\d{2}\.\d{2}\.\d{4}$', '', project_dir.name).upper()


def main() -> int:
    parser = argparse.ArgumentParser(
        description='Download a Z* BSP/UI5 app (ADT filestore) and migrate it to a SAP Fiori tools project'
    )
    parser.add_argument('--cwd', type=str, help='Folder containing .conn_adt')
    parser.add_argument('--name', type=str, help='BSP application name (e.g. ZFOO)')
    parser.add_argument('--out', type=str, help='Local output base directory')
    parser.add_argument('--migrate-dir', type=str, default=None,
                        help='Migrate an existing local project folder (e.g. a git clone) '
                             'instead of downloading. Existing package.json/ui5*.yaml are kept.')
    parser.add_argument('--include-maps', action='store_true', help='Also download *.map files')
    parser.add_argument('--minified', action='store_true',
                        help='Keep the deployed minified files (do not restore *-dbg.* sources)')
    parser.add_argument('--folder-name', type=str, default=None,
                        help='Local folder/zip base name (e.g. "ZFOO_21.08.2026")')
    parser.add_argument('--transport', type=str, default=None,
                        help='Transport request for ui5-deploy.yaml. If omitted, an open request '
                             'that already contains the app is detected automatically.')
    parser.add_argument('--no-scaffold', action='store_true', help='Skip the Fiori tools scaffold')
    parser.add_argument('--git-remote', type=str, default=None, help='Git remote URL to push to')
    parser.add_argument('--fiori-url', type=str, default=None,
                        help='Fiori Launchpad/app URL used as the local preview backend '
                             '(defaults to the ADT host). "?sap-client=NNN" overrides the client.')
    args = parser.parse_args()

    # Captured BEFORE .conn_adt is loaded (load_dotenv fills os.environ from it).
    args.explicit_sap = bool(os.environ.get('ADT_SAP_URL') and os.environ.get('ADT_SAP_USER'))

    if args.cwd:
        set_explicit_working_dir(args.cwd)

    if args.migrate_dir:
        return _main_migrate(args)
    return _main_download(args)


def _scaffold_with_sap(project_dir, webapp_dir, app_name, adt, args, overwrite):
    transport = (args.transport or '').strip() or None
    transport_source = 'selected' if transport else None
    abap_package = None
    deploy_url = deploy_client = deploy_user = None
    verify = False
    if adt is not None:
        deploy_url = (adt.url or '').strip() or None
        deploy_client = (adt.client or '').strip() or None
        deploy_user = (adt.user or '').strip() or None
        verify = bool(getattr(adt.session, 'verify', False))
        abap_package = _find_abap_package(adt, app_name)
        if not transport:
            found = _find_open_transport(adt, app_name)
            if found:
                transport = found['number']
                transport_source = 'auto'
    fiori_url, fiori_client = _backend_from_url(args.fiori_url)
    proxy_url = fiori_url or deploy_url
    proxy_client = fiori_client or (deploy_client if not fiori_url else None)
    ui5_version = _detect_ui5_version([proxy_url, deploy_url], verify)
    info = _write_scaffold(
        project_dir, webapp_dir, app_name,
        transport=transport, proxy_url=proxy_url, proxy_client=proxy_client,
        deploy_url=deploy_url, deploy_client=deploy_client, deploy_user=deploy_user,
        abap_package=abap_package, ui5_version=ui5_version,
        deploy_ignore_cert=not verify, overwrite=overwrite)
    info.update({'transport': transport, 'transport_source': transport_source,
                 'package': abap_package, 'ui5_version': ui5_version, 'backend': proxy_url})
    return info


def _main_migrate(args) -> int:
    project_dir = Path(args.migrate_dir).resolve()
    if not project_dir.is_dir():
        print(json.dumps({'ok': False, 'error': f'folder_not_found: {project_dir}'}))
        return 1
    try:
        if (project_dir / 'ui5.yaml').is_file() and (project_dir / 'webapp' / 'manifest.json').is_file():
            print(json.dumps({'ok': True, 'folder': str(project_dir), 'migrated': False,
                              'reason': 'already_fiori_tools_project'}))
            return 0
        moved = _flatten_into_webapp(project_dir)
        webapp_dir = project_dir / 'webapp'
        if not (webapp_dir / 'manifest.json').is_file():
            print(json.dumps({'ok': True, 'folder': str(project_dir), 'migrated': False,
                              'reason': 'no_manifest_json'}))
            return 0
        removed = _cleanup_stale_files(project_dir, webapp_dir)
        app_name = (args.name or '').strip().upper() or _bsp_name_from_project(project_dir, webapp_dir)
        # Only talk to SAP when the caller (Kuti Sap) passed the logged-in system's
        # credentials explicitly - never fall back to whatever .conn_adt points at.
        adt = None
        if args.explicit_sap:
            try:
                client, _ = _try_sap_client()
                adt = client.adt_client if client else None
            except Exception:
                adt = None
        info = _scaffold_with_sap(project_dir, webapp_dir, app_name, adt, args, overwrite=False)
        print(json.dumps({'ok': True, 'migrated': True, 'app': app_name, 'folder': str(project_dir),
                          'moved_into_webapp': moved, 'removed': removed, 'sap_connected': adt is not None,
                          **info}, ensure_ascii=False))
        return 0
    except Exception as e:
        print(json.dumps({'ok': False, 'error': f'{type(e).__name__}: {e}'}))
        return 1


def _main_download(args) -> int:
    app_name = (args.name or '').strip().upper()
    if not app_name or not args.out:
        print(json.dumps({'ok': False, 'error': 'name_and_out_required'}))
        return 1
    folder_name = (args.folder_name or app_name).strip().replace('/', '_').replace('\\', '_')
    if not folder_name:
        print(json.dumps({'ok': False, 'error': 'folder_name_required'}))
        return 1

    try:
        client, status = _try_sap_client()
        if client is None:
            print(json.dumps({'ok': False, 'error': 'sap_not_configured', 'detail': status}))
            return 1
        adt = client.adt_client

        out_base = Path(args.out)
        local_dir = out_base / folder_name
        if local_dir.exists():
            shutil.rmtree(local_dir)
        webapp_dir = local_dir / 'webapp'
        webapp_dir.mkdir(parents=True, exist_ok=True)

        counter = [0]
        _walk(adt.session, adt.url, app_name, app_name, webapp_dir, counter, set(),
              skip_maps=not args.include_maps, skip_dbg=args.minified)

        if counter[0] == 0:
            shutil.rmtree(local_dir, ignore_errors=True)
            print(json.dumps({'ok': False, 'error': f'no_files_found_for_{app_name}'}))
            return 1

        restored = 0 if args.minified else _restore_dbg_sources(webapp_dir)
        removed = _cleanup_stale_files(webapp_dir)

        info = {}
        if not args.no_scaffold:
            info = _scaffold_with_sap(local_dir, webapp_dir, app_name, adt, args, overwrite=True)

        zip_path = out_base / f"{folder_name}.zip"
        if zip_path.exists():
            zip_path.unlink()
        with zipfile.ZipFile(zip_path, 'w', zipfile.ZIP_DEFLATED) as zf:
            for file_path in local_dir.rglob('*'):
                if file_path.is_file():
                    zf.write(file_path, file_path.relative_to(local_dir.parent))

        git_remote = (args.git_remote or '').strip() or None
        git_result = _git_push(local_dir, git_remote) if git_remote else None

        print(json.dumps({
            'ok': True,
            'app': app_name,
            'folder': str(local_dir),
            'zip': str(zip_path),
            'file_count': counter[0],
            'restored_sources': restored,
            'removed': removed,
            'scaffold': not args.no_scaffold,
            'git': git_result,
            'transport': info.get('transport') or ((args.transport or '').strip() or None),
            **{k: v for k, v in info.items() if k != 'transport'},
        }, ensure_ascii=False))
        return 0
    except Exception as e:
        print(json.dumps({'ok': False, 'error': f'{type(e).__name__}: {e}'}))
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
