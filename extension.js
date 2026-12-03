const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { parseXML } = require('./xmlParser');

const CONNECTABLE_TAGS = new Set(['Item', 'Service']);
const HIDDEN_ATTR_KEYS = new Set(['name', 'uuid', 'type', 'mode', 'sncop', 'dcpg']);

const COLOR_MAP = {
  Landscape: 'charts.purple',
  Services: 'charts.blue',
  Service: 'charts.green',
  SAPGUI: 'charts.green',
  NWBC: 'charts.blue',
  Reference: 'charts.gray',
  FIORI: 'charts.orange',
  SEARCH: 'charts.orange',
  Routers: 'charts.orange',
  Router: 'charts.orange',
  Messageservers: 'charts.yellow',
  Messageserver: 'charts.yellow',
  Workspaces: 'charts.blue',
  Workspace: 'charts.purple',
  Node: 'charts.blue',
  Item: 'charts.green'
};

function iconFor(key) {
  const color = COLOR_MAP[key] || 'charts.gray';
  return new vscode.ThemeIcon('symbol-field', new vscode.ThemeColor(color));
}

function buildServiceMap(root) {
  const map = new Map();
  function walk(node) {
    if (node.tag === 'Service' && node.attrs && node.attrs.uuid) {
      map.set(node.attrs.uuid, node);
    }
    (node.children || []).forEach(walk);
  }
  if (root) walk(root);
  return map;
}

class SapNode extends vscode.TreeItem {
  constructor(xmlNode, collapsibleState, serviceMap) {
    let displayNode = xmlNode;
    if (xmlNode.tag === 'Item' && xmlNode.attrs && xmlNode.attrs.serviceid && serviceMap) {
      const service = serviceMap.get(xmlNode.attrs.serviceid);
      if (service) displayNode = service;
    }

    const label = (displayNode.attrs && displayNode.attrs.name) || displayNode.tag;

    super(label, collapsibleState);
    this.xmlNode = xmlNode;
    this.displayAttrs = displayNode.attrs || {};
    this.displayTag = displayNode.tag;
    this.displayText = displayNode.text;
    this.label2 = label;

    const attrEntries = Object.entries(displayNode.attrs || {}).filter(
      ([k]) => !HIDDEN_ATTR_KEYS.has(k)
    );
    if (attrEntries.length) {
      this.description = attrEntries.map(([k, v]) => `${k}=${v}`).join('  ');
    } else if (displayNode.text) {
      this.description = displayNode.text;
    }

    this.tooltip = attrEntries.length
      ? attrEntries.map(([k, v]) => `${k}: ${v}`).join('\n')
      : displayNode.text || label;

    const colorKey =
      displayNode.tag === 'Service' ? displayNode.attrs.type || 'Service' : xmlNode.tag;
    this.iconPath = iconFor(colorKey);
    this.contextValue = xmlNode.tag;
    this.id = xmlNode.__id;

    if (displayNode.tag === 'Service' && CONNECTABLE_TAGS.has(xmlNode.tag)) {
      this.loginName = label;
      this.loginKey = displayNode.attrs.uuid || label;
      this.contextValue = `${xmlNode.tag}-connectable`;
    }

    this.command = {
      command: 'kutiSap.showDetails',
      title: 'Bilgileri Goster',
      arguments: [this]
    };
  }
}

class KutiSapProvider {
  constructor() {
    this.root = null;
    this.filePath = null;
    this.serviceMap = new Map();
    this.parentMap = new Map();
    this._onDidChangeTreeData = new vscode.EventEmitter();
    this.onDidChangeTreeData = this._onDidChangeTreeData.event;
  }

  refresh() {
    this._onDidChangeTreeData.fire();
  }

  loadFile(filePath) {
    const content = fs.readFileSync(filePath, 'utf8');
    this.root = parseXML(content);
    this.serviceMap = buildServiceMap(this.root);
    this.parentMap = new Map();
    const assignMeta = (node, idPrefix, parent) => {
      node.__id = idPrefix;
      if (parent) this.parentMap.set(node, parent);
      (node.children || []).forEach((child, idx) => assignMeta(child, `${idPrefix}.${idx}`, node));
    };
    assignMeta(this.root, 'root', null);
    this.filePath = filePath;
    this.refresh();
  }

  reload() {
    if (this.filePath) this.loadFile(this.filePath);
  }

  getTreeItem(element) {
    return element;
  }

  getParent(element) {
    if (!element || !element.xmlNode) return null;
    const parentXmlNode = this.parentMap.get(element.xmlNode);
    if (!parentXmlNode || parentXmlNode === this.root) return null;
    return new SapNode(parentXmlNode, vscode.TreeItemCollapsibleState.Collapsed, this.serviceMap);
  }

  getChildren(element) {
    if (!this.root) return [];
    const xmlNode = element ? element.xmlNode : this.root;
    return (xmlNode.children || []).map((child) => {
      const state =
        child.children && child.children.length
          ? vscode.TreeItemCollapsibleState.Collapsed
          : vscode.TreeItemCollapsibleState.None;
      return new SapNode(child, state, this.serviceMap);
    });
  }

  flattenSearchable() {
    if (!this.root) return [];
    const results = [];
    const walk = (xmlNode, ancestors) => {
      (xmlNode.children || []).forEach((child) => {
        const state =
          child.children && child.children.length
            ? vscode.TreeItemCollapsibleState.Collapsed
            : vscode.TreeItemCollapsibleState.None;
        const item = new SapNode(child, state, this.serviceMap);
        const pathLabel = ancestors.concat(item.label2).join(' > ');
        results.push({ item, pathLabel });
        walk(child, ancestors.concat(item.label2));
      });
    };
    walk(this.root, []);
    return results;
  }
}

function findSapshcutPath() {
  const configured = vscode.workspace.getConfiguration('kutiSap').get('sapshcutPath');
  if (configured && fs.existsSync(configured)) return configured;

  const candidates = [
    'C:\\Program Files\\SAP\\FrontEnd\\SAPgui\\sapshcut.exe',
    'C:\\Program Files (x86)\\SAP\\FrontEnd\\SAPgui\\sapshcut.exe'
  ];
  return candidates.find((p) => fs.existsSync(p));
}

function connectToSystem(node, command) {
  if (!node || !node.loginName) return;
  const exe = findSapshcutPath();
  if (!exe) {
    vscode.window.showErrorMessage(
      'Kuti Sap: sapshcut.exe bulunamadi. "kutiSap.sapshcutPath" ayarindan yolunu belirtin.'
    );
    return;
  }

  const args = [`-sysname=${node.loginName}`, '-maxgui'];
  if (command) args.push(`-command=${command}`);

  const child = spawn(exe, args, {
    detached: true,
    stdio: 'ignore'
  });
  child.on('error', (err) =>
    vscode.window.showErrorMessage(`Kuti Sap: baglanti baslatilamadi - ${err.message}`)
  );
  child.unref();
}

function findPythonExe() {
  const configured = vscode.workspace.getConfiguration('kutiSap').get('pythonPath');
  return configured || 'py';
}

function findRunCheckLogonScript() {
  const configured = vscode.workspace.getConfiguration('kutiSap').get('sapToolkitScriptsPath');
  const scriptsDir =
    configured ||
    path.join(process.env.USERPROFILE || '', '.axet-code', 'skills', 'sap-adt-readonly', 'scripts');
  return path.join(scriptsDir, 'run_check_logon.py');
}

function findListZBspAppsScript() {
  const configured = vscode.workspace.getConfiguration('kutiSap').get('sapToolkitScriptsPath');
  const scriptsDir =
    configured ||
    path.join(process.env.USERPROFILE || '', '.axet-code', 'skills', 'sap-adt-readonly', 'scripts');
  return path.join(scriptsDir, 'list_z_bsp_apps.py');
}

function findDownloadBspAppScript() {
  const configured = vscode.workspace.getConfiguration('kutiSap').get('sapToolkitScriptsPath');
  const scriptsDir =
    configured ||
    path.join(process.env.USERPROFILE || '', '.axet-code', 'skills', 'sap-adt-readonly', 'scripts');
  return path.join(scriptsDir, 'download_bsp_app.py');
}

function findListTransportsScript() {
  const configured = vscode.workspace.getConfiguration('kutiSap').get('sapToolkitScriptsPath');
  const scriptsDir =
    configured ||
    path.join(process.env.USERPROFILE || '', '.axet-code', 'skills', 'sap-adt-readonly', 'scripts');
  return path.join(scriptsDir, 'list_transports.py');
}

function findCreateTransportScript() {
  const configured = vscode.workspace.getConfiguration('kutiSap').get('sapToolkitScriptsPath');
  const scriptsDir =
    configured ||
    path.join(process.env.USERPROFILE || '', '.axet-code', 'skills', 'sap-adt-readonly', 'scripts');
  return path.join(scriptsDir, 'create_transport.py');
}

function findConnAdtDir() {
  const configured = vscode.workspace.getConfiguration('kutiSap').get('connAdtDir');
  return configured || process.env.USERPROFILE || '.';
}

function readConnAdtDefaults() {
  const defaults = { username: '', client: '', url: '' };
  try {
    const connFile = path.join(findConnAdtDir(), '.conn_adt');
    if (!fs.existsSync(connFile)) return defaults;
    const content = fs.readFileSync(connFile, 'utf8');
    const userMatch = content.match(/^ADT_SAP_USER=(.*)$/m);
    const clientMatch = content.match(/^ADT_SAP_CLIENT=(.*)$/m);
    const urlMatch = content.match(/^ADT_SAP_URL=(.*)$/m);
    if (userMatch) defaults.username = userMatch[1].trim();
    if (clientMatch) defaults.client = clientMatch[1].trim();
    if (urlMatch) defaults.url = urlMatch[1].trim();
  } catch (err) {
    // ignore, fall back to empty defaults
  }
  return defaults;
}

function credentialsStorePath() {
  return path.join(process.env.USERPROFILE || '.', '.axet-code', 'kuti-sap-credentials.json');
}

function loadCredentialsStore() {
  try {
    const file = credentialsStorePath();
    if (!fs.existsSync(file)) return {};
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    return {};
  }
}

let extContext;
const secretKey = (loginKey) => `kutiSap.password.${loginKey}`;

function writeCredentialsStore(store) {
  const file = credentialsStorePath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(store, null, 2), 'utf8');
}

function getCredentialFor(loginKey) {
  return (loginKey && loadCredentialsStore()[loginKey]) || null;
}

const getPasswordFor = async (loginKey) =>
  (loginKey && (await extContext.secrets.get(secretKey(loginKey)))) || '';

// Sifre duz JSON'da degil VS Code SecretStorage'da (Windows Credential Manager) tutulur.
async function saveCredentialFor(loginKey, creds) {
  if (!loginKey) return;
  const store = loadCredentialsStore();
  store[loginKey] = {
    username: creds.username || '',
    client: creds.client || '',
    url: creds.url || '',
    fioriUrl: creds.fioriUrl || ''
  };
  writeCredentialsStore(store);
  creds.password
    ? await extContext.secrets.store(secretKey(loginKey), creds.password)
    : await extContext.secrets.delete(secretKey(loginKey));
}

// Eski surumun duz metin sakladigi sifreleri SecretStorage'a tasir.
async function migratePlainPasswords() {
  const store = loadCredentialsStore();
  const keys = Object.keys(store).filter((k) => store[k] && store[k].password);
  if (!keys.length) return;
  for (const k of keys) {
    await extContext.secrets.store(secretKey(k), store[k].password);
    delete store[k].password;
  }
  writeCredentialsStore(store);
}

function credsEnv(creds) {
  const env = Object.assign({}, process.env);
  if (creds && creds.username) env.ADT_SAP_USER = creds.username;
  if (creds && creds.password) env.ADT_SAP_PASSWORD = creds.password;
  if (creds && creds.client) env.ADT_SAP_CLIENT = creds.client;
  if (creds && creds.url) env.ADT_SAP_URL = creds.url;
  return env;
}

function lastJsonLine(stdout) {
  const line = stdout.trim().split('\n').filter((l) => l.trim()).pop();
  try {
    return line ? JSON.parse(line) : null;
  } catch (err) {
    return null;
  }
}

function runProcess(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let child;
    try {
      child = spawn(cmd, args, opts);
    } catch (err) {
      return resolve({ code: -1, stdout, stderr: err.message });
    }
    child.stdout && child.stdout.on('data', (d) => (stdout += d.toString()));
    child.stderr && child.stderr.on('data', (d) => (stderr += d.toString()));
    child.on('error', (err) => resolve({ code: -1, stdout, stderr: err.message }));
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

// --- Node.js + npm install (BAS benzeri hazir ortam) ---
const NODE_DIR = 'C:\\Program Files\\nodejs';

function nodeEnv() {
  const env = Object.assign({}, process.env);
  const key = Object.keys(env).find((k) => k.toLowerCase() === 'path') || 'PATH';
  if (fs.existsSync(NODE_DIR) && !(env[key] || '').toLowerCase().includes(NODE_DIR.toLowerCase())) {
    env[key] = `${NODE_DIR};${env[key] || ''}`;
  }
  return env;
}

const hasNode = async () => (await runProcess('node -v', [], { shell: true, env: nodeEnv() })).code === 0;

async function ensureNode() {
  if (await hasNode()) return true;
  const pick = await vscode.window.showWarningMessage(
    'Kuti Sap: Node.js bulunamadi. Proje calistirmak icin Node.js LTS kurulsun mu? (winget)',
    'Kur',
    'Vazgec'
  );
  if (pick !== 'Kur') return false;
  const res = await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: 'Kuti Sap: Node.js LTS kuruluyor...' },
    () =>
      runProcess(
        'winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements',
        [],
        { shell: true }
      )
  );
  if (await hasNode()) return true;
  vscode.window.showErrorMessage(`Kuti Sap: Node.js kurulamadi. ${(res.stderr || res.stdout).trim().slice(-400)}`);
  return false;
}

// package.json olan projede node kontrolu + npm install; sonra klasoru yeni pencerede acar.
async function prepareAndOpenProject(folder) {
  if (fs.existsSync(path.join(folder, 'package.json')) && (await ensureNode())) {
    const res = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: `Kuti Sap: npm install (${path.basename(folder)})...` },
      () => runProcess('npm install --no-audit --no-fund', [], { cwd: folder, shell: true, env: nodeEnv() })
    );
    res.code === 0
      ? vscode.window.showInformationMessage('Kuti Sap: bagimliliklar kuruldu, "npm start" ile calistirabilirsiniz.')
      : vscode.window.showErrorMessage(`Kuti Sap: npm install basarisiz. ${(res.stderr || res.stdout).trim().slice(-400)}`);
  }
  vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(folder), { forceNewWindow: true });
}

const bspAppsCache = new Map();
const transportsCache = new Map();
const loggedInKeys = new Set();

function postToDetailsPanel(loginKey, message) {
  if (!detailsPanel || !detailsPanel.currentNode) return;
  if (detailsPanel.currentNode.loginKey !== loginKey) return;
  detailsPanel.webview.postMessage(message);
}

function loadZBspApps(node, creds) {
  if (!node || !node.loginKey) return;
  const loginKey = node.loginKey;
  const script = findListZBspAppsScript();
  if (!fs.existsSync(script)) {
    postToDetailsPanel(loginKey, {
      command: 'bspApps',
      status: 'error',
      message: `list_z_bsp_apps.py bulunamadi (${script}).`
    });
    return;
  }

  const connDir = findConnAdtDir();
  const python = findPythonExe();

  const env = Object.assign({}, process.env);
  if (creds && creds.username) env.ADT_SAP_USER = creds.username;
  if (creds && creds.password) env.ADT_SAP_PASSWORD = creds.password;
  if (creds && creds.client) env.ADT_SAP_CLIENT = creds.client;
  if (creds && creds.url) env.ADT_SAP_URL = creds.url;

  postToDetailsPanel(loginKey, { command: 'bspApps', status: 'loading' });

  const child = spawn(python, [script, '--cwd', connDir], { env });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (d) => (stdout += d.toString()));
  child.stderr.on('data', (d) => (stderr += d.toString()));
  child.on('error', (err) => {
    postToDetailsPanel(loginKey, { command: 'bspApps', status: 'error', message: err.message });
  });
  child.on('close', (code) => {
    const lastLine = stdout
      .trim()
      .split('\n')
      .filter((line) => line.trim().length)
      .pop();
    let parsed;
    try {
      parsed = lastLine ? JSON.parse(lastLine) : null;
    } catch (err) {
      parsed = null;
    }

    if (code === 0 && parsed && parsed.ok) {
      const apps = parsed.apps || [];
      bspAppsCache.set(loginKey, apps);
      postToDetailsPanel(loginKey, { command: 'bspApps', status: 'ready', apps });
    } else {
      const message = (parsed && (parsed.error || JSON.stringify(parsed.detail))) || stderr || stdout || 'BSP listesi alinamadi';
      postToDetailsPanel(loginKey, { command: 'bspApps', status: 'error', message: message.trim() });
    }
  });
}

function loadTransports(node, creds) {
  if (!node || !node.loginKey) return;
  const loginKey = node.loginKey;
  const script = findListTransportsScript();
  if (!fs.existsSync(script)) {
    postToDetailsPanel(loginKey, {
      command: 'transports',
      status: 'error',
      message: `list_transports.py bulunamadi (${script}).`
    });
    return;
  }

  const connDir = findConnAdtDir();
  const python = findPythonExe();

  const env = Object.assign({}, process.env);
  if (creds && creds.username) env.ADT_SAP_USER = creds.username;
  if (creds && creds.password) env.ADT_SAP_PASSWORD = creds.password;
  if (creds && creds.client) env.ADT_SAP_CLIENT = creds.client;
  if (creds && creds.url) env.ADT_SAP_URL = creds.url;

  postToDetailsPanel(loginKey, { command: 'transports', status: 'loading' });

  const child = spawn(python, [script, '--cwd', connDir], { env });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (d) => (stdout += d.toString()));
  child.stderr.on('data', (d) => (stderr += d.toString()));
  child.on('error', (err) => {
    postToDetailsPanel(loginKey, { command: 'transports', status: 'error', message: err.message });
  });
  child.on('close', (code) => {
    const lastLine = stdout
      .trim()
      .split('\n')
      .filter((line) => line.trim().length)
      .pop();
    let parsed;
    try {
      parsed = lastLine ? JSON.parse(lastLine) : null;
    } catch (err) {
      parsed = null;
    }

    if (code === 0 && parsed && parsed.ok) {
      const transports = parsed.transports || [];
      transportsCache.set(loginKey, transports);
      postToDetailsPanel(loginKey, { command: 'transports', status: 'ready', transports });
    } else {
      const message = (parsed && (parsed.error || JSON.stringify(parsed.detail))) || stderr || stdout || 'Workbench request listesi alinamadi';
      postToDetailsPanel(loginKey, { command: 'transports', status: 'error', message: message.trim() });
    }
  });
}

function createTransport(node, description, creds) {
  if (!node || !node.loginKey) return;
  const loginKey = node.loginKey;
  const desc = (description || '').trim();
  if (!desc) return;

  const script = findCreateTransportScript();
  if (!fs.existsSync(script)) {
    postToDetailsPanel(loginKey, {
      command: 'transportCreate',
      status: 'error',
      message: `create_transport.py bulunamadi (${script}).`
    });
    return;
  }

  const connDir = findConnAdtDir();
  const python = findPythonExe();

  const env = Object.assign({}, process.env);
  if (creds && creds.username) env.ADT_SAP_USER = creds.username;
  if (creds && creds.password) env.ADT_SAP_PASSWORD = creds.password;
  if (creds && creds.client) env.ADT_SAP_CLIENT = creds.client;
  if (creds && creds.url) env.ADT_SAP_URL = creds.url;

  postToDetailsPanel(loginKey, { command: 'transportCreate', status: 'loading' });

  const child = spawn(python, [script, '--cwd', connDir, '--description', desc], { env });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (d) => (stdout += d.toString()));
  child.stderr.on('data', (d) => (stderr += d.toString()));
  child.on('error', (err) => {
    postToDetailsPanel(loginKey, { command: 'transportCreate', status: 'error', message: err.message });
  });
  child.on('close', () => {
    const lastLine = stdout
      .trim()
      .split('\n')
      .filter((line) => line.trim().length)
      .pop();
    let parsed;
    try {
      parsed = lastLine ? JSON.parse(lastLine) : null;
    } catch (err) {
      parsed = null;
    }

    if (parsed && parsed.ok && parsed.transport) {
      const transports = transportsCache.get(loginKey) || [];
      transports.push({ number: parsed.transport, description: desc, status: 'D' });
      transportsCache.set(loginKey, transports);
      postToDetailsPanel(loginKey, {
        command: 'transportCreate',
        status: 'ready',
        transport: parsed.transport,
        description: desc
      });
    } else {
      const message = (parsed && parsed.error) || stderr || stdout || 'Workbench request olusturulamadi';
      postToDetailsPanel(loginKey, { command: 'transportCreate', status: 'error', message: message.trim() });
    }
  });
}

function findDownloadBaseDir() {
  const activeUri = vscode.window.activeTextEditor && vscode.window.activeTextEditor.document
    && !vscode.window.activeTextEditor.document.isUntitled
    ? vscode.window.activeTextEditor.document.uri
    : null;
  if (activeUri) {
    const owningFolder = vscode.workspace.getWorkspaceFolder(activeUri);
    if (owningFolder) return owningFolder.uri.fsPath;
    return path.dirname(activeUri.fsPath);
  }
  const wsFolders = vscode.workspace.workspaceFolders || [];
  if (wsFolders.length) return wsFolders[0].uri.fsPath;
  return path.join(process.env.USERPROFILE || '.', 'Desktop');
}

function todayDdMmYyyy() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(now.getDate())}.${pad(now.getMonth() + 1)}.${now.getFullYear()}`;
}

function getCurrentCustomerName() {
  const wsName = (vscode.workspace.name || '').trim();
  if (wsName) return wsName;
  const wsFolders = vscode.workspace.workspaceFolders || [];
  if (wsFolders.length && wsFolders[0].name) return wsFolders[0].name.trim();
  return '';
}

function resolveCustomerDownloadDir(baseDir, customerName) {
  if (!customerName) return baseDir;
  if (path.basename(baseDir).toLowerCase() === customerName.toLowerCase()) return baseDir;
  const customerDir = path.join(baseDir, customerName);
  fs.mkdirSync(customerDir, { recursive: true });
  return customerDir;
}

function downloadBspApp(node, appName, creds, transport, gitRemote, fioriUrl) {
  if (!node || !node.loginKey) return;
  const loginKey = node.loginKey;
  const name = (appName || '').trim();
  if (!name) return;
  const transportNo = (transport || '').trim();
  const gitRemoteUrl = (gitRemote || '').trim();
  const fioriUrlValue = (fioriUrl || '').trim();

  const script = findDownloadBspAppScript();
  if (!fs.existsSync(script)) {
    postToDetailsPanel(loginKey, {
      command: 'bspDownload',
      status: 'error',
      message: `download_bsp_app.py bulunamadi (${script}).`
    });
    return;
  }

  const connDir = findConnAdtDir();
  const python = findPythonExe();
  const customerName = getCurrentCustomerName();
  const outDir = resolveCustomerDownloadDir(findDownloadBaseDir(), customerName);
  const folderName = `${name}_${todayDdMmYyyy()}`;

  const env = Object.assign({}, process.env);
  if (creds && creds.username) env.ADT_SAP_USER = creds.username;
  if (creds && creds.password) env.ADT_SAP_PASSWORD = creds.password;
  if (creds && creds.client) env.ADT_SAP_CLIENT = creds.client;
  if (creds && creds.url) env.ADT_SAP_URL = creds.url;

  postToDetailsPanel(loginKey, { command: 'bspDownload', status: 'loading' });

  const spawnArgs = [script, '--cwd', connDir, '--name', name, '--out', outDir, '--folder-name', folderName];
  if (transportNo) spawnArgs.push('--transport', transportNo);
  if (gitRemoteUrl) spawnArgs.push('--git-remote', gitRemoteUrl);
  if (fioriUrlValue) spawnArgs.push('--fiori-url', fioriUrlValue);
  const child = spawn(python, spawnArgs, { env });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (d) => (stdout += d.toString()));
  child.stderr.on('data', (d) => (stderr += d.toString()));
  child.on('error', (err) => {
    postToDetailsPanel(loginKey, { command: 'bspDownload', status: 'error', message: err.message });
  });
  child.on('close', () => {
    const lastLine = stdout
      .trim()
      .split('\n')
      .filter((line) => line.trim().length)
      .pop();
    let parsed;
    try {
      parsed = lastLine ? JSON.parse(lastLine) : null;
    } catch (err) {
      parsed = null;
    }

    if (parsed && parsed.ok) {
      postToDetailsPanel(loginKey, {
        command: 'bspDownload',
        status: 'ready',
        folder: parsed.folder,
        zip: parsed.zip,
        fileCount: parsed.file_count,
        transport: parsed.transport,
        transportSource: parsed.transport_source,
        abapPackage: parsed.package,
        git: parsed.git
      });
      const transportSuffix = parsed.transport
        ? ` (transport: ${parsed.transport}${parsed.transport_source === 'auto' ? ', mevcut request bulundu' : ''})`
        : '';
      vscode.window.showInformationMessage(
        `Kuti Sap: ${name} indirildi (${parsed.file_count} dosya)${transportSuffix} -> ${parsed.zip}`
      );
      if (parsed.git) {
        if (parsed.git.ok) {
          vscode.window.showInformationMessage(
            `Kuti Sap: ${name} git'e push edildi -> ${parsed.git.remote} (${parsed.git.branch})`
          );
        } else {
          vscode.window.showErrorMessage(
            `Kuti Sap: git push basarisiz (${parsed.git.error}). ${parsed.git.detail || ''}`
          );
        }
      }
      if (parsed.folder) prepareAndOpenProject(parsed.folder);
    } else {
      const message = (parsed && parsed.error) || stderr || stdout || 'BSP indirme basarisiz';
      postToDetailsPanel(loginKey, { command: 'bspDownload', status: 'error', message: message.trim() });
    }
  });
}

function runAdtLoginTest(node, creds) {
  const script = findRunCheckLogonScript();
  if (!fs.existsSync(script)) {
    vscode.window.showErrorMessage(
      `Kuti Sap: run_check_logon.py bulunamadi (${script}). "kutiSap.sapToolkitScriptsPath" ayarini kontrol edin.`
    );
    return;
  }

  const connDir = findConnAdtDir();
  const python = findPythonExe();
  const label = node && node.loginName ? node.loginName : 'sistem';

  const env = Object.assign({}, process.env);
  if (creds && creds.username) env.ADT_SAP_USER = creds.username;
  if (creds && creds.password) env.ADT_SAP_PASSWORD = creds.password;
  if (creds && creds.client) env.ADT_SAP_CLIENT = creds.client;
  if (creds && creds.url) env.ADT_SAP_URL = creds.url;

  vscode.window.showInformationMessage(`Kuti Sap: ${label} icin ADT login testi baslatiliyor...`);

  const child = spawn(python, [script, '--cwd', connDir], { env });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (d) => (stdout += d.toString()));
  child.stderr.on('data', (d) => (stderr += d.toString()));
  child.on('error', (err) => {
    vscode.window.showErrorMessage(`Kuti Sap: login testi baslatilamadi - ${err.message}`);
  });
  child.on('close', (code) => {
    if (code === 0) {
      vscode.window.showInformationMessage(`Kuti Sap: ${label} icin ADT login basarili.`);
      if (node && node.loginKey) loggedInKeys.add(node.loginKey);
      postToDetailsPanel(node && node.loginKey, { command: 'loginResult', status: 'success' });
      loadZBspApps(node, creds);
      loadTransports(node, creds);
    } else {
      const message = (stdout || stderr || '').trim();
      vscode.window.showErrorMessage(`Kuti Sap: ${label} icin ADT login basarisiz.\n${message}`);
      postToDetailsPanel(node && node.loginKey, { command: 'loginResult', status: 'error', message });
    }
  });
}

function repoNameFromGitUrl(url) {
  let name = (url || '').trim().replace(/\.git$/i, '').replace(/[/\\]+$/, '');
  const idx = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'));
  name = idx >= 0 ? name.slice(idx + 1) : name;
  return name || 'repo';
}

function cloneGitRepo(node, url, creds) {
  if (!node || !node.loginKey) return;
  const loginKey = node.loginKey;
  const repoUrl = (url || '').trim();
  if (!repoUrl) {
    postToDetailsPanel(loginKey, { command: 'gitClone', status: 'error', message: 'Once bir git linki yapistirin.' });
    return;
  }

  const destBase = findDownloadBaseDir();
  const folderName = `${repoNameFromGitUrl(repoUrl)}_${todayDdMmYyyy()}`;
  const destPath = path.join(destBase, folderName);

  postToDetailsPanel(loginKey, { command: 'gitClone', status: 'loading' });

  const child = spawn('git', ['clone', repoUrl, destPath]);
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (d) => (stdout += d.toString()));
  child.stderr.on('data', (d) => (stderr += d.toString()));
  child.on('error', (err) => {
    postToDetailsPanel(loginKey, { command: 'gitClone', status: 'error', message: err.message });
  });
  child.on('close', async (code) => {
    if (code === 0) {
      postToDetailsPanel(loginKey, { command: 'gitClone', status: 'loading', message: 'Clonlandi, migration kontrol ediliyor...' });
      const migration = await migrateProject(destPath, creds);
      postToDetailsPanel(loginKey, { command: 'gitClone', status: 'ready', folder: destPath, migration });
      vscode.window.showInformationMessage(`Kuti Sap: proje clonlandi -> ${destPath}`);
      prepareAndOpenProject(destPath);
    } else {
      const message = (stderr || stdout || 'git clone basarisiz').trim();
      postToDetailsPanel(loginKey, { command: 'gitClone', status: 'error', message });
    }
  });
}

// Neo / Web IDE / SE38 yapisindaki projeyi Fiori tools yapisina cevirir (zaten cevrilmisse dokunmaz).
async function migrateProject(folder, creds) {
  const script = findDownloadBspAppScript();
  if (!fs.existsSync(script)) return { ok: false, error: `download_bsp_app.py bulunamadi (${script})` };
  const args = [script, '--cwd', findConnAdtDir(), '--migrate-dir', folder];
  creds && creds.fioriUrl && args.push('--fiori-url', creds.fioriUrl);
  const res = await runProcess(findPythonExe(), args, { env: credsEnv(creds) });
  const parsed = lastJsonLine(res.stdout);
  return parsed || { ok: false, error: (res.stderr || res.stdout || 'migration basarisiz').trim() };
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderDetailsHtml(node, password = '') {
  const attrs = node.displayAttrs || {};
  const showAttrsTable = !node.loginName;
  const rows = showAttrsTable
    ? Object.entries(attrs)
        .map(
          ([k, v]) =>
            `<tr><td class="key">${escapeHtml(k)}</td><td class="val">${escapeHtml(v)}</td></tr>`
        )
        .join('')
    : '';
  const textRow = showAttrsTable && node.displayText
    ? `<tr><td class="key">text</td><td class="val">${escapeHtml(node.displayText)}</td></tr>`
    : '';

  let credentialsSection = '';
  let fioriUrlDefault = '';
  if (node.loginName) {
    const saved = getCredentialFor(node.loginKey) || {};
    const defaults = readConnAdtDefaults();
    const username = saved.username || defaults.username || '';
    const client = saved.client || defaults.client || '';
    const url = saved.url || '';
    const serverAddr = attrs.server || '';
    fioriUrlDefault = saved.fioriUrl || saved.url || '';

    credentialsSection = `
  <div class="card">
    <h3><span class="icon">&#128273;</span>Giris Bilgileri</h3>
    <div class="field">
      <label for="urlInput">SAP URL (ADT / HTTPS)</label>
      <input id="urlInput" type="text" placeholder="https://host:44300" value="${escapeHtml(url)}" />
      ${serverAddr ? `<div class="hint">SAPGUI adresi: ${escapeHtml(serverAddr)} (bu farkli bir port, ADT icin degil)</div>` : ''}
    </div>
    <div class="field-row">
      <div class="field">
        <label for="userInput">Kullanici Adi</label>
        <input id="userInput" type="text" value="${escapeHtml(username)}" />
      </div>
      <div class="field">
        <label for="clientInput">Client</label>
        <input id="clientInput" type="text" value="${escapeHtml(client)}" />
      </div>
    </div>
    <div class="field">
      <label for="passInput">Sifre</label>
      <input id="passInput" type="password" value="${escapeHtml(password)}" />
    </div>
    <div class="buttons">
      <button id="saveBtn" class="secondary">Kaydet</button>
      <button id="loginBtn" class="primary">Login</button>
    </div>
  </div>`;
  } else {
    credentialsSection = `<div class="card muted-card"><p class="muted">Bu oge dogrudan baglanilabilir bir sistem degil.</p></div>`;
  }

  const cachedApps = (node.loginKey && bspAppsCache.get(node.loginKey)) || [];
  const bspOptionsHtml = cachedApps
    .map(
      (app) =>
        `<option value="${escapeHtml(app.name)}" label="${escapeHtml(app.description || '')}"></option>`
    )
    .join('');
  const bspHidden = cachedApps.length ? '' : ' style="display:none"';
  const bspStatusText = cachedApps.length
    ? `${cachedApps.length} adet Z* BSP uygulamasi listelendi.`
    : '';
  const cachedTransports = (node.loginKey && transportsCache.get(node.loginKey)) || [];
  const transportOptionsHtml = cachedTransports
    .map(
      (tr) =>
        `<option value="${escapeHtml(tr.number)}">${escapeHtml(tr.number)} - ${escapeHtml(tr.description || '')}</option>`
    )
    .join('');
  const transportStatusText = cachedTransports.length
    ? `${cachedTransports.length} adet workbench request listelendi.`
    : '';
  const isLoggedIn = Boolean(node.loginKey && loggedInKeys.has(node.loginKey));
  const gitCloneHidden = isLoggedIn ? '' : ' style="display:none"';
  const gitCloneSection = node.loginName
    ? `
  <div id="gitCloneSection" class="card"${gitCloneHidden}>
    <h3><span class="icon">&#128279;</span>Git'ten Proje Cek</h3>
    <div class="field">
      <label for="gitCloneInput">Repo Linki</label>
      <input id="gitCloneInput" type="text" autocomplete="off" placeholder="https://github.com/kullanici/repo.git" />
    </div>
    <div class="buttons">
      <button id="gitCloneBtn" class="primary">&#11015; Indir</button>
    </div>
    <div id="gitCloneStatus" class="status muted"></div>
  </div>`
    : '';

  const bspSection = node.loginName
    ? `
  <div id="bspSection" class="card"${bspHidden}>
    <h3><span class="icon">&#128230;</span>BSP Application (Z*)</h3>
    <div class="field">
      <label for="bspInput">Z* BSP Uygulamasi Ara</label>
      <input id="bspInput" type="text" list="bspAppsList" autocomplete="off" placeholder="Yazmaya baslayin, oneriler gorunecek..." />
      <datalist id="bspAppsList">${bspOptionsHtml}</datalist>
      <div id="bspStatus" class="status muted">${escapeHtml(bspStatusText)}</div>
    </div>
    <div class="divider"></div>
    <div class="field">
      <label for="transportSelect">Workbench Request</label>
      <select id="transportSelect">
        <option value="">(Secmeden indir)</option>
        ${transportOptionsHtml}
      </select>
      <div id="transportStatus" class="status muted">${escapeHtml(transportStatusText)}</div>
      <div class="buttons">
        <button id="transportRefreshBtn" class="secondary">&#8635; Yenile</button>
        <button id="transportNewToggleBtn" class="secondary">+ Yeni Request Olustur</button>
      </div>
      <div id="transportNewForm" class="subform" style="display:none">
        <input id="transportNewDesc" type="text" placeholder="Request aciklamasi..." />
        <div class="buttons">
          <button id="transportNewCreateBtn" class="secondary">Olustur</button>
        </div>
        <div id="transportNewStatus" class="status muted"></div>
      </div>
    </div>
    <div class="divider"></div>
    <div class="field">
      <label for="fioriUrlInput">Fiori URL (opsiyonel, deploy hedefi host:port icin)</label>
      <input id="fioriUrlInput" type="text" autocomplete="off" placeholder="https://fiori-host:port" value="${escapeHtml(fioriUrlDefault)}" />
      <div class="hint">Bos birakilirsa ADT baglanti adresi kullanilir; degistirip Kaydet'e basarsaniz sonraki indirmelerde varsayilan olarak gelir.</div>
    </div>
    <div class="field">
      <label for="gitRemoteInput">Git Remote URL (opsiyonel)</label>
      <input id="gitRemoteInput" type="text" autocomplete="off" placeholder="https://github.com/kullanici/repo.git" />
    </div>
    <div class="buttons">
      <button id="bspDownloadBtn" class="primary">&#11015; ADT ile Indir (Zip)</button>
    </div>
    <div id="bspDownloadStatus" class="status muted"></div>
  </div>`
    : '';

  return `<!DOCTYPE html>
<html lang="tr">
<head>
<meta charset="UTF-8">
<style>
  * { box-sizing: border-box; }
  body {
    font-family: var(--vscode-font-family);
    padding: 0;
    margin: 0;
    color: var(--vscode-foreground);
    background: var(--vscode-editor-background);
  }
  .container { max-width: 560px; margin: 0 auto; padding: 20px 22px 32px; }
  .header {
    padding-bottom: 14px;
    margin-bottom: 18px;
    border-bottom: 1px solid var(--vscode-editorWidget-border, rgba(128,128,128,0.3));
  }
  .header h2 {
    margin: 0;
    font-size: 17px;
    font-weight: 600;
    letter-spacing: 0.2px;
  }
  .card {
    background: var(--vscode-editorWidget-background, rgba(128,128,128,0.06));
    border: 1px solid var(--vscode-editorWidget-border, rgba(128,128,128,0.25));
    border-radius: 8px;
    padding: 16px 18px;
    margin-bottom: 16px;
  }
  .muted-card { padding: 14px 18px; }
  .card h3 {
    margin: 0 0 14px 0;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.6px;
    text-transform: uppercase;
    color: var(--vscode-descriptionForeground, var(--vscode-foreground));
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .card h3 .icon { font-size: 13px; opacity: 0.9; }
  .divider {
    height: 1px;
    background: var(--vscode-editorWidget-border, rgba(128,128,128,0.2));
    margin: 14px 0;
  }
  table { width: 100%; border-collapse: collapse; }
  tr:last-child td { border-bottom: none; }
  td { padding: 6px 4px; border-bottom: 1px solid var(--vscode-editorWidget-border, rgba(128,128,128,0.15)); vertical-align: top; font-size: 12.5px; }
  .key { font-weight: 600; width: 38%; opacity: 0.75; padding-right: 10px; }
  .val { word-break: break-all; }
  .muted { opacity: 0.65; }
  .hint { font-size: 11px; opacity: 0.6; margin-top: 2px; }
  .field { margin-bottom: 12px; display: flex; flex-direction: column; gap: 5px; }
  .field:last-child { margin-bottom: 0; }
  .field-row { display: flex; gap: 12px; margin-bottom: 12px; }
  .field-row .field { flex: 1; margin-bottom: 0; }
  .field label { font-size: 11px; font-weight: 600; letter-spacing: 0.3px; opacity: 0.75; text-transform: uppercase; }
  .field input, .field select, select {
    background: var(--vscode-input-background);
    color: var(--vscode-input-foreground);
    border: 1px solid var(--vscode-input-border, rgba(128,128,128,0.4));
    border-radius: 4px;
    padding: 7px 10px;
    font-size: 13px;
    font-family: inherit;
    width: 100%;
    outline: none;
  }
  .field input:focus, .field select:focus, select:focus {
    border-color: var(--vscode-focusBorder);
  }
  .subform {
    margin-top: 10px;
    padding-top: 10px;
    border-top: 1px dashed var(--vscode-editorWidget-border, rgba(128,128,128,0.25));
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .buttons { display: flex; gap: 8px; margin-top: 12px; flex-wrap: wrap; }
  .buttons:first-child { margin-top: 0; }
  button {
    background: var(--vscode-button-secondaryBackground);
    color: var(--vscode-button-secondaryForeground);
    border: none;
    border-radius: 4px;
    padding: 7px 14px;
    cursor: pointer;
    font-size: 12.5px;
    font-family: inherit;
    transition: opacity 0.1s ease;
  }
  button.primary {
    background: var(--vscode-button-background);
    color: var(--vscode-button-foreground);
  }
  button:hover { opacity: 0.85; }
  button:active { opacity: 0.7; }
  .status { font-size: 11.5px; margin-top: 6px; min-height: 14px; }
  .status.status-error { color: var(--vscode-errorForeground, #f14c4c); }
  .status.status-success { color: var(--vscode-terminal-ansiGreen, #3fb950); }
  .status.status-loading { color: var(--vscode-descriptionForeground); font-style: italic; }
</style>
</head>
<body>
<div class="container">
  <div class="header"><h2>${escapeHtml(node.label2)}</h2></div>
  ${showAttrsTable ? `<div class="card"><h3><span class="icon">&#8505;</span>Ozellikler</h3><table>${rows}${textRow}</table></div>` : ''}
  ${credentialsSection}
  ${gitCloneSection}
  ${bspSection}
</div>
  <script>
    const bspApps = ${JSON.stringify(cachedApps)};
    const initialTransports = ${JSON.stringify(cachedTransports)};
    const vscode = acquireVsCodeApi();
    function readCreds() {
      const u = document.getElementById('userInput');
      const p = document.getElementById('passInput');
      const c = document.getElementById('clientInput');
      const url = document.getElementById('urlInput');
      const fioriUrl = document.getElementById('fioriUrlInput');
      return {
        username: u ? u.value : '',
        password: p ? p.value : '',
        client: c ? c.value : '',
        url: url ? url.value : '',
        fioriUrl: fioriUrl ? fioriUrl.value : ''
      };
    }
    const saveBtn = document.getElementById('saveBtn');
    if (saveBtn) {
      saveBtn.addEventListener('click', () => vscode.postMessage({ command: 'save', creds: readCreds() }));
    }
    const loginBtn = document.getElementById('loginBtn');
    if (loginBtn) {
      loginBtn.addEventListener('click', () => vscode.postMessage({ command: 'login', creds: readCreds() }));
    }

    function setStatus(el, text, type) {
      if (!el) return;
      el.textContent = text;
      el.classList.remove('status-error', 'status-success', 'status-loading');
      if (type) el.classList.add('status-' + type);
    }

    const gitCloneSectionEl = document.getElementById('gitCloneSection');
    const gitCloneInput = document.getElementById('gitCloneInput');
    const gitCloneStatus = document.getElementById('gitCloneStatus');
    const gitCloneBtn = document.getElementById('gitCloneBtn');
    if (gitCloneBtn) {
      gitCloneBtn.addEventListener('click', () => {
        const url = (gitCloneInput && gitCloneInput.value || '').trim();
        if (!url) {
          setStatus(gitCloneStatus, 'Once bir git linki yapistirin.', 'error');
          return;
        }
        setStatus(gitCloneStatus, 'Indiriliyor...', 'loading');
        vscode.postMessage({ command: 'gitClone', url, creds: readCreds() });
      });
    }

    let currentBspApps = bspApps;
    const bspSectionEl = document.getElementById('bspSection');
    const bspList = document.getElementById('bspAppsList');
    const bspStatus = document.getElementById('bspStatus');
    const bspInputEl = document.getElementById('bspInput');
    const bspDownloadStatus = document.getElementById('bspDownloadStatus');

    let currentTransports = initialTransports;
    const transportSelect = document.getElementById('transportSelect');
    const transportStatus = document.getElementById('transportStatus');
    const transportRefreshBtn = document.getElementById('transportRefreshBtn');
    const transportNewToggleBtn = document.getElementById('transportNewToggleBtn');
    const transportNewForm = document.getElementById('transportNewForm');
    const transportNewDesc = document.getElementById('transportNewDesc');
    const transportNewCreateBtn = document.getElementById('transportNewCreateBtn');
    const transportNewStatus = document.getElementById('transportNewStatus');

    function renderTransportOptions(transports) {
      if (!transportSelect) return;
      const previous = transportSelect.value;
      transportSelect.innerHTML = '';
      const emptyOpt = document.createElement('option');
      emptyOpt.value = '';
      emptyOpt.textContent = '(Secmeden indir)';
      transportSelect.appendChild(emptyOpt);
      transports.forEach((tr) => {
        const opt = document.createElement('option');
        opt.value = tr.number;
        opt.textContent = tr.number + ' - ' + (tr.description || '');
        transportSelect.appendChild(opt);
      });
      if (previous && transports.some((tr) => tr.number === previous)) {
        transportSelect.value = previous;
      }
    }

    if (transportRefreshBtn) {
      transportRefreshBtn.addEventListener('click', () => {
        setStatus(transportStatus, 'Workbench request listesi yenileniyor...', 'loading');
        vscode.postMessage({ command: 'loadTransports', creds: readCreds() });
      });
    }

    if (transportNewToggleBtn) {
      transportNewToggleBtn.addEventListener('click', () => {
        if (!transportNewForm) return;
        transportNewForm.style.display = transportNewForm.style.display === 'none' ? 'block' : 'none';
      });
    }

    if (transportNewCreateBtn) {
      transportNewCreateBtn.addEventListener('click', () => {
        const description = (transportNewDesc && transportNewDesc.value || '').trim();
        if (!description) {
          setStatus(transportNewStatus, 'Once bir aciklama yazin.', 'error');
          return;
        }
        setStatus(transportNewStatus, 'Olusturuluyor...', 'loading');
        vscode.postMessage({ command: 'createTransport', description, creds: readCreds() });
      });
    }

    const bspDownloadBtn = document.getElementById('bspDownloadBtn');
    if (bspDownloadBtn) {
      bspDownloadBtn.addEventListener('click', () => {
        const name = (bspInputEl && bspInputEl.value || '').trim();
        if (!name) {
          setStatus(bspDownloadStatus, 'Once bir Z* BSP uygulamasi secin/yazin.', 'error');
          return;
        }
        const transport = (transportSelect && transportSelect.value || '').trim();
        const gitRemoteEl = document.getElementById('gitRemoteInput');
        const gitRemote = (gitRemoteEl && gitRemoteEl.value || '').trim();
        const fioriUrlEl = document.getElementById('fioriUrlInput');
        const fioriUrl = (fioriUrlEl && fioriUrlEl.value || '').trim();
        setStatus(bspDownloadStatus, 'Indiriliyor...', 'loading');
        vscode.postMessage({ command: 'bspDownload', name, transport, gitRemote, fioriUrl, creds: readCreds() });
      });
    }

    function renderBspOptions(apps) {
      if (!bspList) return;
      bspList.innerHTML = '';
      apps.forEach((app) => {
        const opt = document.createElement('option');
        opt.value = app.name;
        if (app.description) opt.label = app.description;
        bspList.appendChild(opt);
      });
    }

    window.addEventListener('message', (event) => {
      const msg = event.data;
      if (!msg) return;
      if (msg.command === 'bspApps') {
        if (msg.status === 'loading') {
          setStatus(bspStatus, 'SE80 Z* BSP uygulamalari yukleniyor...', 'loading');
        } else if (msg.status === 'error') {
          setStatus(bspStatus, 'Hata: ' + (msg.message || 'BSP listesi alinamadi'), 'error');
        } else if (msg.status === 'ready') {
          currentBspApps = msg.apps || [];
          renderBspOptions(currentBspApps);
          setStatus(bspStatus, currentBspApps.length + ' adet Z* BSP uygulamasi listelendi.', 'success');
          if (bspSectionEl && currentBspApps.length) bspSectionEl.style.display = 'block';
        }
      } else if (msg.command === 'bspDownload') {
        if (!bspDownloadStatus) return;
        if (msg.status === 'loading') {
          setStatus(bspDownloadStatus, 'Indiriliyor...', 'loading');
        } else if (msg.status === 'error') {
          setStatus(bspDownloadStatus, 'Hata: ' + (msg.message || 'Indirme basarisiz'), 'error');
        } else if (msg.status === 'ready') {
          const transportSuffix = msg.transport
            ? ' (transport: ' + msg.transport + (msg.transportSource === 'auto' ? ', mevcut request bulundu' : '') + ')'
            : ' (transport: yok, ui5-deploy.yaml icinde doldurun)';
          const packageSuffix = msg.abapPackage ? ' [paket: ' + msg.abapPackage + ']' : '';
          let text = (msg.fileCount || 0) + ' dosya indirildi' + transportSuffix + packageSuffix + ': ' + (msg.zip || msg.folder || '');
          let type = 'success';
          if (msg.git) {
            text += msg.git.ok
              ? ' | Git: push edildi -> ' + msg.git.remote
              : ' | Git: HATA (' + msg.git.error + ')';
            if (!msg.git.ok) type = 'error';
          }
          setStatus(bspDownloadStatus, text, type);
        }
      } else if (msg.command === 'transports') {
        if (msg.status === 'loading') {
          setStatus(transportStatus, 'Workbench request listesi yukleniyor...', 'loading');
        } else if (msg.status === 'error') {
          setStatus(transportStatus, 'Hata: ' + (msg.message || 'Workbench request listesi alinamadi'), 'error');
        } else if (msg.status === 'ready') {
          currentTransports = msg.transports || [];
          renderTransportOptions(currentTransports);
          setStatus(transportStatus, currentTransports.length + ' adet workbench request listelendi.', 'success');
        }
      } else if (msg.command === 'transportCreate') {
        if (msg.status === 'loading') {
          setStatus(transportNewStatus, 'Olusturuluyor...', 'loading');
        } else if (msg.status === 'error') {
          setStatus(transportNewStatus, 'Hata: ' + (msg.message || 'Olusturulamadi'), 'error');
        } else if (msg.status === 'ready') {
          currentTransports = currentTransports.concat([{ number: msg.transport, description: msg.description || '' }]);
          renderTransportOptions(currentTransports);
          if (transportSelect) transportSelect.value = msg.transport;
          setStatus(transportStatus, currentTransports.length + ' adet workbench request listelendi.', 'success');
          setStatus(transportNewStatus, msg.transport + ' olusturuldu ve secildi.', 'success');
          if (transportNewDesc) transportNewDesc.value = '';
        }
      } else if (msg.command === 'loginResult') {
        if (msg.status === 'success' && gitCloneSectionEl) {
          gitCloneSectionEl.style.display = 'block';
        }
      } else if (msg.command === 'gitClone') {
        if (!gitCloneStatus) return;
        if (msg.status === 'loading') {
          setStatus(gitCloneStatus, msg.message || 'Indiriliyor...', 'loading');
        } else if (msg.status === 'error') {
          setStatus(gitCloneStatus, 'Hata: ' + (msg.message || 'Clonlama basarisiz'), 'error');
        } else if (msg.status === 'ready') {
          const m = msg.migration || {};
          const info = m.migrated
            ? ' | Fiori tools yapisina cevrildi' + (m.transport ? ' (transport: ' + m.transport + ')' : '')
            : m.ok === false ? ' | Migration HATA: ' + m.error : '';
          setStatus(gitCloneStatus, 'Clonlandi: ' + (msg.folder || '') + info, m.ok === false ? 'error' : 'success');
        }
      }
    });
  </script>
</body>
</html>`;
}

let detailsPanel;

async function showDetails(node) {
  if (!node) return;

  if (!detailsPanel) {
    detailsPanel = vscode.window.createWebviewPanel(
      'kutiSapDetails',
      'Kuti Sap Bilgileri',
      vscode.ViewColumn.Beside,
      { enableScripts: true, retainContextWhenHidden: true }
    );
    detailsPanel.onDidDispose(() => {
      detailsPanel = undefined;
    });
    detailsPanel.webview.onDidReceiveMessage(async (message) => {
      if (!message) return;
      const node = detailsPanel.currentNode;
      if (message.command === 'save') {
        await saveCredentialFor(node && node.loginKey, message.creds || {});
        vscode.window.showInformationMessage('Kuti Sap: giris bilgileri kaydedildi.');
      } else if (message.command === 'login') {
        await saveCredentialFor(node && node.loginKey, message.creds || {});
        runAdtLoginTest(node, message.creds);
      } else if (message.command === 'bspDownload') {
        downloadBspApp(node, message.name, message.creds, message.transport, message.gitRemote, message.fioriUrl);
      } else if (message.command === 'loadTransports') {
        loadTransports(node, message.creds);
      } else if (message.command === 'createTransport') {
        createTransport(node, message.description, message.creds);
      } else if (message.command === 'gitClone') {
        cloneGitRepo(node, message.url, message.creds);
      }
    });
  }

  detailsPanel.currentNode = node;
  detailsPanel.title = node.label2;
  detailsPanel.webview.html = renderDetailsHtml(node, await getPasswordFor(node.loginKey));
  detailsPanel.reveal(vscode.ViewColumn.Beside, true);
}

function findDefaultLandscapeFile() {
  const candidates = [];
  if (process.env.APPDATA) {
    candidates.push(path.join(process.env.APPDATA, 'SAP', 'Common', 'SAPUILANDSCAPE.xml'));
  }
  const wsFolders = vscode.workspace.workspaceFolders || [];
  for (const folder of wsFolders) {
    candidates.push(path.join(folder.uri.fsPath, 'SAPUILANDSCAPE.xml'));
  }
  return candidates.find((p) => p && fs.existsSync(p));
}

function activate(context) {
  extContext = context;
  migratePlainPasswords().catch((err) =>
    vscode.window.showErrorMessage(`Kuti Sap: sifreler guvenli depoya tasinamadi - ${err.message}`)
  );
  const provider = new KutiSapProvider();
  const treeView = vscode.window.createTreeView('kutiSapView', { treeDataProvider: provider });

  const defaultFile = findDefaultLandscapeFile();
  if (defaultFile) {
    try {
      provider.loadFile(defaultFile);
    } catch (err) {
      vscode.window.showErrorMessage(`Kuti Sap: dosya okunamadi - ${err.message}`);
    }
  }

  context.subscriptions.push(
    treeView,
    vscode.commands.registerCommand('kutiSap.search', async () => {
      if (!provider.root) {
        vscode.window.showErrorMessage('Kuti Sap: once bir landscape dosyasi acin.');
        return;
      }
      const entries = provider.flattenSearchable();
      if (!entries.length) {
        vscode.window.showInformationMessage('Kuti Sap: landscape bos, aranacak bir sey yok.');
        return;
      }
      const picked = await vscode.window.showQuickPick(
        entries.map((entry) => ({
          label: entry.item.label2,
          description: entry.item.displayTag,
          detail: entry.pathLabel,
          entry
        })),
        {
          placeHolder: 'Workspace / sistem / servis ara...',
          matchOnDescription: true,
          matchOnDetail: true
        }
      );
      if (!picked) return;
      try {
        await treeView.reveal(picked.entry.item, { select: true, focus: true, expand: true });
      } catch (err) {
        vscode.window.showErrorMessage(`Kuti Sap: bulunamadi/gosterilemedi - ${err.message}`);
      }
      showDetails(picked.entry.item);
    }),
    vscode.commands.registerCommand('kutiSap.openLandscape', async () => {
      const uris = await vscode.window.showOpenDialog({
        canSelectMany: false,
        filters: { 'SAP Landscape': ['xml'] },
        title: 'SAPUILANDSCAPE.xml dosyasini sec'
      });
      if (uris && uris[0]) {
        try {
          provider.loadFile(uris[0].fsPath);
          vscode.window.showInformationMessage(`Kuti Sap: ${uris[0].fsPath} yuklendi`);
        } catch (err) {
          vscode.window.showErrorMessage(`Kuti Sap: dosya okunamadi - ${err.message}`);
        }
      }
    }),
    vscode.commands.registerCommand('kutiSap.refresh', () => {
      try {
        provider.reload();
        provider.refresh();
      } catch (err) {
        vscode.window.showErrorMessage(`Kuti Sap: yenilenemedi - ${err.message}`);
      }
    }),
    vscode.commands.registerCommand('kutiSap.connect', (node) => connectToSystem(node)),
    vscode.commands.registerCommand('kutiSap.showDetails', (node) => showDetails(node))
  );
}

function deactivate() {}

module.exports = { activate, deactivate };
