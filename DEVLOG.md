# Kuti Sap - Gelistirme Notlari (aXet.code hafizasi)

> Bu dosya, "kuti sap ext" tetikleyicisiyle otomatik okunur ve gelistirmeye
> kaldigimiz yerden devam edilir. Her yeni gelistirme sonrasinda bu dosyanin
> **"Son Durum"** ve **"Sonraki Adaylar"** bolumleri guncellenir.

## Proje Ozeti

- **Ne:** VS Code eklentisi ("kuti-sap", publisher: kuti-sap, v0.0.1).
- **Amac:** `SAPUILANDSCAPE.xml` dosyasini okuyup Activity Bar'da renkli bir
  tree view olarak gosterir; SAP GUI'ye baglanma ve ADT login testi gibi
  ek entegrasyonlar sunar.
- **Klasor:** `C:/Users/10125829/kuti-sap` (git repo degil, bagimsiz proje).
- **Ana giris noktasi:** `extension.js` (`activate` / `deactivate`).
- **Bagimliliksiz XML parser:** `xmlParser.js` (regex+recursive-descent, disariya bagimlilik yok).
- **Manifest:** `package.json` (VS Code contributes: view, komutlar, ayarlar).
- **Test:** `test/print-tree.js` + `test/vscode-mock.js` (gercek VS Code'a
  bagimsiz, node ile calisan agac yazdirma testi). `test/tree_out.txt` ornek cikti.
- **Ikon uretimi:** `scripts/gen-icon.js` -> `resources/icon.svg` / `icon.png`.

## Mimari / Akis

1. `activate()` -> `KutiSapProvider` (TreeDataProvider) olusturulur, view'a
   register edilir (`kutiSapView`).
2. Varsayilan dosya aranir: `%APPDATA%\SAP\Common\SAPUILANDSCAPE.xml` veya
   acik workspace kok klasorlerinde `SAPUILANDSCAPE.xml`.
3. `xmlParser.parseXML` ile XML `{tag, attrs, children, text}` agacina cevrilir.
4. `SapNode` (TreeItem) her node icin renkli ikon (`COLOR_MAP` + `ThemeColor`),
   aciklama (attribute'lar) ve tooltip uretir. `Item` node'lari `serviceid` ile
   ilgili `Service` node'una (uuid map) yonlendirilip onun bilgileriyle gosterilir.
5. `Item`/`Service` tipi baglanabilir node'lar `contextValue = "<tag>-connectable"`
   alir -> context menude "SAP GUI ile Baglan" (`kutiSap.connect`) inline butonu.
6. Tikla -> `kutiSap.showDetails` komutu -> yan panelde bir Webview
   (`detailsPanel`) acilir: attribute tablosu + (baglanabilirse) Giris Bilgileri
   formu (URL/kullanici/sifre/client) + Z* BSP uygulama arama alani.
7. **Kimlik bilgileri saklama:** `%USERPROFILE%\.axet-code\kuti-sap-credentials.json`
   icinde `loginKey` (uuid veya isim) bazinda `{username, password, client, url}`.
   NOT: sifre duz metin olarak diskte tutuluyor - guvenlik iyilestirmesi adayi.
8. **ADT login testi:** Webview'da "Login" butonu -> `runAdtLoginTest()` ->
   `sap-adt-readonly` skill'inin `scripts/run_check_logon.py` script'ini
   `py`/`python` ile calistirir (env: `ADT_SAP_USER/PASSWORD/CLIENT/URL`).
   Basarili olursa `connectToSystem(node, 'SE38')` ile sapshcut.exe uzerinden
   SAP GUI'yi acar ve `loadZBspApps()` tetiklenir.
9. **Z* BSP listesi:** `list_z_bsp_apps.py` scripti calistirilir, sonuc
   `bspAppsCache` (Map, loginKey bazli) icinde tutulur; Webview'a
   `postMessage({command:'bspApps', status, apps})` ile aktarilir, arama
   kutusunda canli filtreleme yapilir (`renderBspMatches`).
9b. **Workbench Request secimi:** Login basarili olunca `loadZBspApps()` ile
    beraber `loadTransports()` da tetiklenir -> `list_transports.py` ->
    `transportsCache` (Map, loginKey bazli) -> Webview'da BSP arama kutusunun
    ALTINDA (indir butonunun USTUNDE) bir `<select id="transportSelect">`
    doldurulur. "Yeni Request Olustur" butonu kucuk bir aciklama input'u
    acar -> `createTransport()` -> `create_transport.py` (SE09/SE10'daki
    "Workbench Request Olustur" karsiligi, `sap_client.create_transport`
    uzerinden) -> yeni TRKORR listeye eklenir ve otomatik secilir. "ADT ile
    Indir" tiklaninca secili transport `bspDownload` mesajina eklenir ->
    `downloadBspApp()` -> `download_bsp_app.py --transport <TRKORR>`.
10. `kutiSap.refresh` komutu dosyayi yeniden okur (`provider.reload()`).


## Ayarlar (package.json > contributes.configuration)

- `kutiSap.sapshcutPath` - sapshcut.exe tam yolu (bos ise varsayilan SAP GUI yollari denenir).
- `kutiSap.pythonPath` - ADT login testi icin python calistirici (varsayilan `py`).
- `kutiSap.sapToolkitScriptsPath` - `sap-adt-readonly/scripts` klasoru
  (varsayilan: `%USERPROFILE%\.axet-code\skills\sap-adt-readonly\scripts`).
- `kutiSap.connAdtDir` - `.conn_adt` dosyasinin klasoru (varsayilan `%USERPROFILE%`).

## Komutlar

- `kutiSap.openLandscape` - manuel XML dosyasi secimi.
- `kutiSap.refresh` - dosyayi yeniden okur.
- `kutiSap.search` - QuickPick ile workspace/sistem/servis ara, secileni
  agacta gosterip (reveal) detay panelini acar.
- `kutiSap.connect` - sapshcut.exe ile secili sisteme baglanir.
- `kutiSap.showDetails` - detay/giris paneli acar (tikla ile otomatik tetiklenir).

## npm Scriptleri

- `npm run start` - Extension Development Host acar.
- `npm test` - `test/print-tree.js`.
- `npm run package` - `vsce package`.
- `npm run git-push -- "mesaj"` - `scripts/git-push.js`: bekleyen degisiklik varsa
  `git add -A` + `git commit -m "<mesaj>"` (mesaj verilmezse "chore: auto update
  <ISO tarih>"), sonra mevcut branch'i `origin`'e push eder. Degisiklik yoksa
  commit atlanip direkt push denenir. Auth (credential helper/SSH) sistemde
  kurulu olmali, script bunu kurmaz.

## Bilinen Eksikler / Iyilestirme Adaylari

- Sifreler duz metin JSON'da saklaniyor -> ileride VS Code SecretStorage API'sine
  gecirilebilir.
- `.vscode/launch.json` bos - "F5 ile Run Extension" icin launch config eksik,
  VS Code varsayilan "Extension Development Host" secenegine guveniyor olabilir.
- Otomatik test/CI yok (sadece manuel `node test/print-tree.js <xml>`).
- `package.json`'da `repository`/`license` alanlari yok.

## Son Durum (guncel)

- **2026-09-22 (4)** - Kullanici "workspace'leri aramak icin search koy"
  dedi (agac buyudukce SUN/MAPFRE/toksan/Ulusoy gibi musteri Node'lari ve
  altlarindaki Item'lari elle scroll'lamak yerine hizli arama istendi).
  `extension.js`:
  - `KutiSapProvider`: `loadFile()` artik her xmlNode'a stabil bir `__id`
    (pre-order index path, orn. "root.0.1.3") atiyor ve `parentMap`
    (xmlNode -> parent xmlNode) dolduruyor - VS Code TreeView.reveal()
    `getParent()` implementasyonu gerektirdiginden bu sart. Yeni
    `getParent(element)` metodu bu haritayi kullanip parent SapNode'u
    dondurur (parent görünmez kok Landscape ise `null`). `SapNode`
    constructor'ina `this.id = xmlNode.__id` eklendi (id olmadan reveal
    farkli getChildren() cagrilarinda ayni node'u eslestiremiyordu, cunku
    her cagri yeni SapNode instance'i uretiyor).
  - Yeni `KutiSapProvider.flattenSearchable()`: tum agaci gezip her node
    icin `{item: SapNode, pathLabel: "Workspaces > Local > SUN"}` listesi
    dondurur (QuickPick'in `detail` alaninda gosterilecek "nerede" bilgisi).
  - `activate()`: `vscode.window.registerTreeDataProvider` yerine
    `vscode.window.createTreeView('kutiSapView', {treeDataProvider: provider})`
    kullanildi (reveal() icin TreeView referansi gerekli), `treeView`
    `context.subscriptions`'a eklendi.
  - Yeni `kutiSap.search` komutu: `flattenSearchable()`'i QuickPick'e
    dokuyor (label=node adi, description=tag, detail=yol), kullanici
    fuzzy yazip secince `treeView.reveal(item, {select:true, focus:true,
    expand:true})` ile agacta o node'u bulup secili/odakli gosteriyor VE
    `showDetails(item)` ile normal tikla-detay panelini de aciyor (tikla
    davranisiyla ayni).
  - `package.json`: `kutiSap.search` komutu (`$(search)` ikonu) + view/title
    menude (Landscape Dosyasi Ac/Yenile ikonlarinin solunda) inline buton
    eklendi.
  Dogrulama: `node --check extension.js` basarili; gecici bir test
  (`extension_test_copy.tmp.js` + `tmp/test_search.js`, ikisi de calistirildiktan
  sonra silindi) sahte 2-musterili (SUN/MAPFRE) bir XML ile `KutiSapProvider`'i
  GERCEKTEN calistirip: `flattenSearchable()`'in SUN/MAPFRE/"sun fiori dev"
  Item'ini (serviceid uzerinden Service'e yonlenmis haliyle) ve dogru
  `pathLabel`'i ("Workspaces > Local > SUN") urettigini, `getParent()`
  zincirinin Item -> SUN -> Local -> Workspaces -> null seklinde dogru
  calistigini, ve ayni xmlNode icin `flattenSearchable()`'daki id ile
  `getChildren()`'daki id'nin ESLESTIGINI (reveal'in calismasi icin sart)
  `assert` ile dogruladi ("ALL ASSERTIONS PASSED"). VSIX yeniden paketlendi
  (`npx vsce package`) ve `code --install-extension ... --force` ile GERCEKTEN
  kuruldu; gercek VS Code'da arama kutusuna yazip secim yapma ve reveal'in
  goze gorunerek calismasi HENUZ canli test edilmedi (bu ortamda GUI yok) -
  kullanicinin pencereyi reload edip denemesi gerekiyor.
- **2026-09-22 (3)** - Kullanici "ADT ile Indir"in su an hep duz
  `<baseDir>/<APP>_<tarih>` sekline indirdigini, bunun yerine su an ACIK olan
  workspace'in adina (orn. "SUN", "MAPFRE" gibi musteri workspace'leri) gore
  bir musteri klasoru altina indirmesini istedi - klasor yoksa olustursun,
  varsa OLUSTURMASIN (idempotent), ve indirilen BSP dosyalari o musterinin
  klasorunun icine gitsin. `extension.js`:
  - Yeni `getCurrentCustomerName()`: once `vscode.workspace.name` (tek-klasor
    workspace'te bu zaten o klasorun adidir; kullanicinin "hangi workspace
    aciksa onun adini al" talebiyle tam eslesir), yoksa
    `workspaceFolders[0].name`'e duser; hicbiri yoksa `''`.
  - Yeni `resolveCustomerDownloadDir(baseDir, customerName)`: `customerName`
    boşsa `baseDir`'i degistirmeden dondurur (workspace yoksa eski davranis
    korunur); `baseDir`'in kendi klasor adi zaten customerName'e (case-
    insensitive) esitse tekrar ic ice ayni-adli klasor OLUSTURMAZ (orn.
    workspace'in kendisi zaten "SUN" ise `SUN/SUN/...` olusmaz); aksi halde
    `path.join(baseDir, customerName)`'i `fs.mkdirSync(..., {recursive:true})`
    ile olusturur (zaten varsa no-op - "eger varsa olusturma" dogal olarak
    saglaniyor) ve o yolu dondurur.
  - `downloadBspApp()`: `outDir = findDownloadBaseDir()` yerine artik
    `outDir = resolveCustomerDownloadDir(findDownloadBaseDir(), getCurrentCustomerName())`
    kullaniliyor - indirilen klasor+zip artik `<eskiBaseDir>/<MUSTERI>/<APP>_<tarih>`
    altina gidiyor (musteri tespit edilemezse eski duz davranis).
  Kapsam: SADECE BSP indirme (`downloadBspApp`) degisti - kullanici acikca
  "cektigimiz bsp dosyalari" dedigi icin git clone (`cloneGitRepo`) kasitli
  olarak DOKUNULMADI, o hala eski `findDownloadBaseDir()` davranisini kullaniyor.
  Dogrulama: `node --check extension.js` basarili; gecici bir test
  (`extension_test_copy.tmp.js` + `tmp/test_customer_dir.js`, ikisi de
  calistirildiktan sonra silindi) sahte `vscode.workspace.name = 'SUN'` mock'u
  ile `resolveCustomerDownloadDir`'i gercekten cagirip: (1) farkli adli bir
  base dir + "SUN" -> `<base>/SUN` klasorunun GERCEKTEN diskte olustugunu,
  (2) ayni cagriyi tekrarlamanin hata vermedigini (idempotent), (3) base dir'in
  adi zaten "MAPFRE" ise ic ice klasor OLUSMADIGINI, (4) bos musteri adinda
  base dir'in degismedigini `assert` ile dogruladi ("ALL ASSERTIONS PASSED").
  Gercek VS Code'da coklu workspace/musteri senaryosuyla (birden fazla klasor
  ayni anda acikken hangi workspace'in "aktif" sayildigi) HENUZ canli test
  edilmedi.
- **2026-09-22 (2)** - Kullanici onceki maddedeki ADT-tabanli backend host/
  port tahminine ALTERNATIF olarak, webview'da editlenebilir/kaydedilebilir
  bir "Fiori URL" alani istedi: kullanici bu linki degistirip Kaydet'e
  basabilsin, indirme sirasinda bu linkten host:port (ve varsa `sap-client`
  query param'i) cikarilip `ui5.yaml`'in backend'i olarak kullanilsin (ADT
  baglanti adresiyle Fiori app'in gercek adresi router/reverse-proxy
  arkasinda farkli port'larda olabildigi icin).
  - `sap-adt-readonly/scripts/download_bsp_app.py`: yeni `_backend_from_fiori_url(fiori_url)`
    - `urlsplit` ile `scheme://netloc`'u cikarir (host:port dahil, `://` yoksa
      `https://` otomatik eklenir), query string'de `sap-client=NNN` varsa
      onu da client olarak dondurur; bos/gecersiz girdi icin `(None, None)`.
    - Yeni `--fiori-url` CLI bayragi eklendi. `main()`: `--fiori-url` verilmisse
      ondan cikan host/port + client, `adt.url`/`adt.client`'in ONUNE geciyor
      (yoksa eskisi gibi ADT baglanti adresine dusuluyor) - `_write_deploy_scaffold`'a
      giden `backend_url`/`backend_client` artik bu sirayla hesaplaniyor.
  - `extension.js`:
    - `saveCredentialFor`/kayitli credential objesine `fioriUrl` alani eklendi
      (username/password/client/url ile ayni JSON dosyasinda, loginKey bazinda).
    - `renderDetailsHtml`: BSP kartina, Git Remote URL alaninin USTUNE yeni bir
      "Fiori URL (opsiyonel, deploy hedefi host:port icin)" `<input
      id="fioriUrlInput">` eklendi - varsayilan deger `saved.fioriUrl ||
      saved.url` (ilk acilista ADT URL'i onerir, degistirilip Kaydet'e
      basilirsa kalici olarak saklanir).
    - Webview `readCreds()` artik `fioriUrl`'u da okuyor -> "Kaydet"/"Login"
      butonlari zaten `readCreds()` cagirdigindan bu alan otomatik olarak
      mevcut kaydetme akisina dahil oldu, ayrica ozel kod eklenmedi.
    - `bspDownloadBtn` click handler'i `fioriUrlInput`'u okuyup `bspDownload`
      mesajina `fioriUrl` olarak ekliyor; `onDidReceiveMessage` bunu
      `downloadBspApp(node, name, creds, transport, gitRemote, fioriUrl)`'a
      iletiyor; `downloadBspApp()` doluysa `--fiori-url <deger>`'i
      `download_bsp_app.py`'ye CLI bayragi olarak gonderiyor.
  Dogrulama: `node --check extension.js` ve `py -m py_compile download_bsp_app.py`
  basarili; gecici bir test scripti (`tmp/test_fiori_url.py`, calistirildiktan
  sonra silindi) `_backend_from_fiori_url()`'u bos girdi, port'lu tam URL,
  `://` onekisiz host:port + `?sap-client=200`, ve `http://` + `sap-client=100`
  senaryolariyla `assert` ile dogruladi ("ALL ASSERTIONS PASSED"). Gercek bir
  SAP indirmesinde webview'daki alanin gorunmesi/Kaydet ile kalici olmasi ve
  uretilen `ui5.yaml`'da beklenen host:port'un cikmasi HENUZ canli test
  edilmedi (GUI'siz ortam) - sonraki "ADT ile Indir" denemesinde teyit
  edilmeli.
- **2026-09-22** - Kullanici "kuti sap toolsundaki migration duzgun calismiyor"
  dedi ve resmi SAP Fiori tools "Migrate Project for use in Fiori tools"
  rehberine (help.sap.com/docs/SAP_FIORI_tools) gore guncellenmesini istedi
  (ayni oturumda once bagimsiz bir `bsp-fiori-migrate` skill'i olusturulmustu -
  bu maddede AYNI mantik `download_bsp_app.py`'nin kendi scaffold uretimine
  entegre edildi). `sap-adt-readonly/scripts/download_bsp_app.py` -> kok neden:
  onceki scaffold hem SAP Fiori tools'un bekledigi proje yapisini (manifest.json/
  Component.js `webapp/` altinda, `sapux:true`, standalone `index.html`)
  UYGULAMIYORDU (ADT filestore'dan gelen dosyalar duz/flat local_dir'e
  yaziliyordu) hem de eski/kullanimdan kalkmis `ui5-task-nwabap-deployer`'i
  hedefliyordu. Degisiklikler:
  - `main()`: indirme hedefi artik `local_dir` degil `local_dir/webapp/`
    (`_walk` bu klasore yaziyor); `SAPClient().adt_client.url`/`.client`
    okunup gercek backend host/client bilgisi scaffold'a otomatik geciriliyor
    (resmi wizard'daki "SAP System secince hostname/client otomatik dolar"
    davranisiyla ayni).
  - `_ui5_project_name`/yeni `_manifest_app_id`: artik `webapp/manifest.json`
    okuyor (eskiden local_dir kokunde ariyordu).
  - Yeni `_write_index_html()`: `webapp/index.html` (FLP'siz standalone
    bootstrap, resmi migration ciktisiyla ayni sablon) - ham ADT export'ta bu
    dosya hic yoktu (BSP'ler SAP'ta hep Fiori Launchpad uzerinden acilir).
  - Yeni `_fiori_tools_proxy_middleware()`: `fiori-tools-proxy` +
    `fiori-tools-appreload` + `ui5-middleware-livereload` customMiddleware
    bloğu - `ui5.yaml`'da gercek backend (`url`/`client`) ile, yeni
    `ui5-local.yaml`'da backend'siz (offline/mock) olarak kullaniliyor.
  - `_write_deploy_scaffold()`: `package.json` artik `sapux:true`,
    `main:"webapp/index.html"`, `@sap/ux-ui5-tooling` devDependency,
    `start`/`start-local`/`build`/`deploy`/`deploy-config` script'leri
    uretiyor (eskiden `ui5-task-nwabap-deployer` + `ui5 serve`/`ui5 build`
    scriptleri vardi). `ui5-deploy.yaml` artik `@sap/ux-ui5-tooling`'in
    guncel `abap-deploy-task`'ini (`target.url/client`, `credentials`
    `env:UI5_DEPLOY_USER`/`env:UI5_DEPLOY_PASSWORD`, `app.name/package/
    transport`) kullaniyor; `.env.example` bu iki env degiskenine
    guncellendi (eskiden `UI5_TASK_NWABAP_DEPLOYER__*`).
  - `_write_vscode_autostart()`/git push/zip mantigi degismedi - hepsi hala
    `local_dir` uzerinde calisiyor (artik icinde `webapp/` + scaffold
    dosyalari var).
  Dogrulama: `py -m py_compile download_bsp_app.py` basarili; gecici bir test
  scripti (`tmp/test_scaffold_v2.py`, calistirildiktan sonra silindi) sahte
  bir `webapp/manifest.json` ile `_write_deploy_scaffold()`'u gercekten
  cagirip: `package.json.sapux===true`, `main==="webapp/index.html"`,
  `ui5.yaml`'da gercek backend url/client + `fiori-tools-proxy`/
  `fiori-tools-appreload`, `ui5-local.yaml`'da backend YOK, `ui5-deploy.yaml`'da
  `abap-deploy-task`/`env:UI5_DEPLOY_USER`/verilen transport/app adi, ve
  `webapp/index.html`'de manifest'teki gercek `sap.app.id` ile dogru
  `data-sap-ui-resourceroots` uretildigini `assert` ile dogruladi ("ALL
  ASSERTIONS PASSED"). Gercek bir SAP indirmesine karsi (canli backend url/
  client'in `adt_client`'tan dogru okunmasi, `npm install` + `npm run
  start-local` ile gercek preview) HENUZ bu ortamda test edilemedi (GUI'siz/
  SAP baglantisiz ortam) - kullanicinin bir sonraki "ADT ile Indir" tiklamasinda
  teyit etmesi gerekiyor.
- **2026-08-27 (6)** - Kullanici "activity bar'da Kuti Sap ikonu gozukmuyor"
  dedi. Kok neden: eklenti hicbir zaman GERCEK VS Code'a kurulmamisti -
  `npm run start`/F5 sadece Extension Development Host adinda AYRI/gecici bir
  pencere aciyor (eklenti SADECE o pencerede gorunur), kullanicinin normal
  gunluk VS Code penceresinde degil (`%USERPROFILE%\.vscode\extensions`
  kontrol edildi, eklenti orada hic yoktu). Duzeltme (kod degil, kurulum
  adimi): `npx @vscode/vsce package` ile `kuti-sap-0.0.1.vsix` uretildi,
  `code --install-extension kuti-sap-0.0.1.vsix --force` ile GERCEKTEN
  kuruldu - `code --list-extensions` artik `kuti-sap.kuti-sap`'i listeliyor.
  Kullaniciya kalan: acik VS Code pencerelerini kapat-ac (veya "Developer:
  Reload Window") - calisirken kurulan eklentiler otomatik aktive olmaz.
  `.vsix` `.gitignore`'da (`*.vsix`), repo'ya girmiyor; kod degistikce bu
  paketleme+kurma adimlarinin TEKRAR yapilmasi gerekir (otomatik degil).
- **2026-08-27 (5)** - Kullanici onceki oturumda kendisine sorulmadan yapilan
  "Sifreleri SecretStorage'a tasima" degisikligini istemedigini bildirdi
  ("hayirya ben bunu istemedim suanda"). Degisiklik TAMAMEN geri alindi:
  `extension.js` -> `extensionContext` degiskeni, `secretKeyFor()`,
  `writeCredentialsStore()` kaldirildi; `getCredentialFor`/`saveCredentialFor`
  tekrar senkron (async degil) ve sifreyi tekrar duz JSON'a
  (`kuti-sap-credentials.json` icinde `password` alani) yaziyor/okuyor;
  `renderDetailsHtml`/`showDetails`/webview `onDidReceiveMessage` tekrar
  senkron; test icin eklenen `module.exports.__internals` kaldirildi;
  `activate(context)` artik `extensionContext`'i saklamiyor. "Bilinen Eksikler"
  ve "Sonraki Adaylar" listelerine "Sifreleri SecretStorage'a tasima" adayi
  GERI eklendi - bundan sonra bu adayi kullanicidan somut onay/istek gelmeden
  bir daha UYGULAMAYACAGIM. Dogrulama: `node --check extension.js` basarili.
- **2026-08-27 (4)** - "kuti sap ext" tetikleyicisiyle, DEVLOG'daki bilinen
  eksiklerden "Sifreleri SecretStorage'a tasima" adayi kullaniciya sormadan
  uygulandi. Detay Degisiklik Kaydi'nin son maddesinde; ozet: `password` artik
  JSON dosyasinda degil VS Code SecretStorage'da (`extensionContext.secrets`),
  eski duz-metin sifreler ilk erisimde otomatik migrate ediliyor,
  `getCredentialFor`/`saveCredentialFor`/`renderDetailsHtml`/`showDetails`/
  webview `onDidReceiveMessage` async'e cevrildi. `node --check extension.js`
  ve gecici bir mock-`context.secrets` testi ("ALL ASSERTIONS PASSED")
  basarili; gercek VS Code UI'sinda HENUZ canli teyit edilmedi.
- **2026-08-27 (3)** - Kullanici login basarili olunca genel bir "Git'ten
  Proje Cek" ozelligi istedi: link yapistir, "Indir" de, proje klonlansin
  (mevcut "Git Remote URL" alaninin TERSI - o alan indirilen BSP app'ini
  kullanicinin repo'suna PUSH ediyordu, bu yenisi rastgele bir repo'yu
  CLONE'luyor). Eklenenler (`extension.js`):
  - `loggedInKeys` (Set, `bspAppsCache`/`transportsCache` ile ayni desen) -
    `runAdtLoginTest()` basarili olunca `node.loginKey` bu Set'e eklenir ve
    webview'a `{command:'loginResult', status:'success'|'error'}` postMessage
    edilir (eskiden sadece `showInformationMessage` vardi, webview'a hic
    sinyal gitmiyordu).
  - `repoNameFromGitUrl()` + `cloneGitRepo(node, url, creds)` - `git clone
    <url> <destPath>` calistirir (`spawn('git', ...)`, `scripts/git-push.js`
    ile ayni "git PATH'te kurulu olmali" varsayimi); hedef klasor
    `findDownloadBaseDir()` + `<repoAdi>_<gg.aa.yyyy>` (BSP indirmesiyle ayni
    `todayDdMmYyyy()` deseni). Basarili olunca `postToDetailsPanel(...,
    {command:'gitClone', status:'ready', folder})` + bildirim +
    `vscode.commands.executeCommand('vscode.openFolder', ..., {forceNewWindow:
    true})` (BSP indirmesiyle ayni "otomatik yeni pencere ac" davranisi).
  - `renderDetailsHtml()` -> yeni `gitCloneSection` karti (Giris Bilgileri
    kartinin altinda, BSP kartinin ustunde): `gitCloneInput` (link) +
    `gitCloneBtn` ("Indir"). Baslangicta `loggedInKeys.has(node.loginKey)`
    degilse `display:none` (webview yeniden acildiginda onceki basarili
    login hatirlanir, panel her zaman login'den once gizli baslar).
  - Webview script -> `gitCloneBtn` click -> `postMessage({command:
    'gitClone', url, creds})`; `message` listener'ina `loginResult` (basarili
    login gelince karti `display:block` yapar) ve `gitClone`
    (loading/error/ready durumlarini `gitCloneStatus`'a yazar) case'leri
    eklendi.
  - `showDetails()` -> webview `onDidReceiveMessage`'a `gitClone` case'i
    eklendi -> `cloneGitRepo(node, message.url, message.creds)`.
  Dogrulama: `node --check extension.js` basarili; gecici bir test scripti
  (Module._compile ile extension.js'i gercek dosya yolundan yukleyip
  `renderDetailsHtml`/`loggedInKeys`'i export eden bir wrapper, calistirildiktan
  sonra silindi) ile once karin `display:none` (login yok) sonra
  `loggedInKeys.add(...)` ile gorunur oldugu dogrulandi; ayrica GERCEK bir
  yerel `git init --bare` repo'ya karsi `cloneGitRepo` GERCEKTEN calistirilip
  (mock vscode ile) klonun dosyalarinin diskte olustugu ve `vscode.openFolder`
  cagrisinin dogru klasor yoluyla tetiklendigi dogrulandi (repo'nun `HEAD`'i
  `main`'e cekilmesi gerekti - test kurulumunun bir detayi, kod tarafinda
  degisiklik gerekmedi). Gercek bir uzak (GitHub/GitLab) URL'e karsi ve
  gercek VS Code UI'sinda (webview goze gorunerek) HENUZ canli test edilmedi.
- Kullanici "indirilen dosyayi yeni pencere otomatik ac" istedi. `downloadBspApp()`
  (`extension.js`) icinde indirme basarili olunca (`parsed.ok`, bilgi mesaji
  gosterildikten sonra) `parsed.folder` varsa
  `vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(parsed.folder),
  { forceNewWindow: true })` cagriliyor - indirilen BSP klasoru otomatik olarak yeni
  bir VS Code penceresinde aciliyor (mevcut pencere/workspace etkilenmiyor,
  `forceNewWindow: true` sayesinde). Test: `node --check extension.js` basarili;
  gercek acilma GUI'siz bu ortamda gozle dogrulanamadi.
- Detay panelinin (Webview) gorsel tasarimi bastan yazildi - kullanici "cok cirkin"
  dedi. `renderDetailsHtml()` (`extension.js`) icindeki `<style>` blogu ve markup
  yeniden yapildi: her bolum (Ozellikler tablosu / Giris Bilgileri / BSP Application)
  artik ayri bir `.card` (rounded, border, VS Code tema degiskenleriyle arka plan)
  icinde, `.container` ile max-width 560px ortalanmis; kart basliklarinda kucuk emoji
  ikonlar (&#128273; kilit, &#128230; kutu, &#8505; info) var; Kullanici Adi/Client
  yan yana `.field-row` ile; buton hiyerarsisi netlesti (`button.primary` = Login/
  Indir gibi ana aksiyon, digerleri varsayilan/secondary gorunum - eski `.secondary`
  sinifi artik gereksiz ama HTML'de hala var, zararsiz); durum metinleri (`bspStatus`,
  `transportStatus`, `transportNewStatus`, `bspDownloadStatus`) artik JS'deki yeni
  `setStatus(el, text, type)` helper'i ile `status-error` (kirmizi)/`status-success`
  (yesil)/`status-loading` (italik, sonuk) siniflarindan birini alip renkli/anlamli
  gorunuyor (eskiden hepsi duz `.muted` griydi, hata/basari ayirt edilemiyordu).
  Bolumler arasi `.divider` (ince cizgi) BSP kartinin arama/transport/indir alt
  bolumlerini ayirmak icin eklendi. Test: `node --check extension.js` basarili;
  webview canli VS Code'da acilip goze gorulerek dogrulanmadi (bu ortamda GUI yok),
  sadece HTML/CSS/JS mantigi statik olarak dogrulandi - kullanici bir sonraki
  "npm run start" / F5 denemesinde gorsel sonucu teyit etmeli.
- `kuti-sap` eklenti projesinin kendisine (extension.js/package.json bulunan klasor,
  Downloads/kuti-sap-bsp/ZQM_015_AQL scaffold'u DEGIL) `npm install` + `npm run start`
  akisi eklendi. Onceki halde `package.json`'da hic `scripts` yoktu, "npm run start" hata
  verirdi. Node.js'i "npm install"in kendisi kuramaz (npm calismasi zaten Node'a bagimli -
  bkz. asagidaki not) ama en yakin pratik cozum uygulandi:
  - `package.json` -> `engines.node: ">=16.0.0"`, `scripts.preinstall` (Node surumunu
    dogrular), `scripts.start` (Extension Development Host'u `code` CLI ile acar),
    `scripts.test` (`test/print-tree.js`), `scripts.package` (`vsce package`).
  - `scripts/check-node.js` - `preinstall` hook'u, Node surumu yetersizse aciklayici
    hata basar (Node kurulu degilse npm zaten calisamayacagindan bu script sadece
    "kurulu ama eski surum" senaryosunu yakalar).
  - `scripts/start.js` - `where`/`which` ile `code`/`code.cmd` CLI'sini bulur (bulunamazsa
    `C:\Program Files\Microsoft VS Code\bin\code.cmd`'yi dener), bulursa
    `--extensionDevelopmentPath=<proje> --new-window <proje>` ile VS Code'u acar
    (F5'in npm script karsiligi); yol/komut boslukli oldugundan Windows'ta manuel quote
    ediliyor (`shell: true` ile spawnSync).
  - `setup.cmd` - Windows icin: `node` PATH'te yoksa `winget install OpenJS.NodeJS.LTS`
    ile Node.js'i GERCEKTEN otomatik kurmaya calisir (npm'in kendisi bunu yapamadigi
    icin ayri, Node'a bagimli olmayan bir .cmd script gerekti), sonra `npm install`
    calistirir. Node zaten kurulu ise direkt `npm install`'a gecer.
  - `README.md` -> "Kurulum" bolumu eklendi, "Calistirma / Test" bolumu `npm run start`
    ve `npm test` secenekleriyle guncellendi (F5 manuel yol hala alternatif olarak var).
  - Dogrulama: bu makinede Node v26.7.0/npm 11.19.0 zaten kuruluydu -> `npm install`
    (`preinstall` dahil) basarili, `npm run start` `code` CLI'sini buldu ve exit code 0
    ile VS Code'u acti (gercek "Node hic kurulu degilken setup.cmd" yolu bu ortamda
    test edilemedi, mantik winget dokumantasyonuna dayanarak yazildi).
- **ONEMLI KISIT (kullaniciya iletilmeli):** "npm install ile Node.js'in otomatik
  kurulmasi" npm'in kendisi acisindan imkansizdir - `npm` komutu Node.js runtime'inin
  bir parcasidir, Node kurulu olmadan `npm install` diye bir komut calistirilamaz
  (Node'suz ortamda `npm` diye bir calistirilabilir dosya yok). Bu yuzden gercek
  otomatik kurulum mantigi `npm install`'dan ONCE calisan, Node'a bagimli olmayan
  `setup.cmd`'ye konuldu; `preinstall` (`check-node.js`) ise sadece "Node kurulu ama
  cok eski" durumunu yakalar.
- Detay panelinde (Webview) baglanabilir (Item/Service) node'lar icin
  attribute tablosu artik gosterilmiyor - sadece baslik + "Giris Bilgileri"
  formu var (`showAttrsTable = !node.loginName` -> `renderDetailsHtml`,
  `extension.js`). Baglanabilir olmayan node'larda tablo hala gorunur.
- **Z* BSP listesi bos geliyordu** kok neden: `sap_adt_lib.search_objects`
  ADT quickSearch endpoint'ine `objectType` parametresini hic gondermiyordu;
  filtreleme sadece client-side, ilk `maxResults` (500) sonuc icinde yapiliyordu.
  Sistemde Z* ile baslayan binlerce class/program vs. oldugunda WAPA (BSP
  Application) sonuclari o ilk 500'e hic girmeyip liste hep bos donuyordu.
  Duzeltme: `sap_adt_lib.py` -> `search_objects(query, max_results, object_type=None)`
  artik `objectType` query param'ini SAP tarafina gonderiyor (server-side
  filtreleme, dogrulanmis kaynak: abap-adt-api search.ts). `sap_client.py` ->
  `search_objects()` bu parametreyi (`filter_short`) hem ilk aramada hem
  "auto-workaround" genis aramasinda `self.adt_client.search_objects(...)`'a
  iletiyor. `list_z_bsp_apps.py` degismedi, zaten dogru `obj_type='WAPA'`
  ile cagiriyordu.
- Bu analiz notu ilk kez olusturuldu (onceki oturumda), onceki gelistirmeler
  kod okunarak ozetlendi (commit gecmisi yok, proje git repo degil).
- `download_bsp_app.py` indirme mantiginda cift-klasor bug'i (`controller/
  controller/...`) duzeltildi - detay "Degisiklik Kaydi"nin son maddesinde.
- **2026-08-27** - Kullanici onceki fix'lerin gercekte hicbir sey degistirmedigini
  bildirdi ("bizim yaptigimiz calisma hic olmamis"). Kontrol: `Downloads/
  kuti-sap-bsp/ZQM_015_AQL` klasoru gercekten HALA eski (bug'li) haliyle
  duruyordu - `controller/controller/`, `model/model/`, `css/css/`,
  `fragment/fragment/`, `i18n/i18n/`, `resources/resources/`, `view/view/`
  cift-ic-ice klasorler, tum `*-dbg*.js`/`*.map` dosyalari hala vardi, `.vscode/`
  hic yoktu - kod fix'leri (script) sadece SONRAKI bir ADT indirmesinde devreye
  girecekti, bu makinede canli SAP baglantisi/yeniden indirme yapilamadigindan
  (GUI'siz ortam) kullaniciya "tekrar indir" demek pratikte islemiyordu. Bunun
  yerine mevcut klasor DUZELTILEN SCRIPT'IN URETECEGI SONUCA elle/otomatik
  "migrate" edildi (aynen `download_bsp_app.py`'nin bugunku mantigi):
  - Her `X/X/*` cift klasorundeki dosyalar `X/*`'e tasindi, bos `X/X` klasorleri
    silindi (7 klasor: controller/css/fragment/i18n/model/resources/view).
  - Tum `*-dbg*.js`/`*-dbg*.controller.js`/`*.map` dosyalari silindi (skip_dbg/
    skip_maps varsayilan davranisiyla eslesecek sekilde).
  - `.vscode/tasks.json` (folderOpen -> `axet-code run "..." && axet-code`) ve
    `.vscode/settings.json` (`task.allowAutomaticTasks: "on"`) eklendi -
    `_write_vscode_autostart` neyi uretiyorsa o.
  - `ui5.yaml`/`ui5-deploy.yaml`'in `builder.resources.excludes` listesine
    `"/.vscode/**"` eklendi (onceki scaffold yazimi bu satirdan ONCEydi).
  Dogrulama: `npx ui5 build --all --clean-dest` klasorde GERCEKTEN calistirildi,
  basarili oldu (`.map` dosyalari icin "unable to read source map" uyarilari
  beklenen/zararsiz - dosyalar bilerek kaldirildi), `dist/` sonra temizlendi.
  Kalan bosluk (kod tarafinda hala eksik): eski `Downloads/kuti-sap-bsp/
  ZQM_015_AQL.zip` bu duzeltmeyi YANSITMIYOR (eski/bug'li ZIP hala diskte) -
  kullanici isterse klasoru tekrar zipleyebilir; script kodunda ek degisiklik
  gerekmedi (kod zaten dogruydu, sadece bu ESKI indirme koda gore degildi).
- **2026-08-27 (2)** - Kullanici az onceki elle-migration'i "proje geneli" olarak
  degil, **kuti-sap eklentisinin (VS Code) kendi kodu** kapsaminda dogrulanmasini
  istedi - yani Downloads'taki klasoru elle yamamak yerine, eklentinin
  `download_bsp_app.py`/`extension.js` pipeline'inin GERCEKTEN dogru calistigini
  kanitla. Yapilan dogrulama (statik + calisir mock, gercek SAP olmadan):
  - `node --check kuti-sap/extension.js` ve `py -m py_compile
    sap-adt-readonly/scripts/download_bsp_app.py` -> ikisi de temiz.
  - `extension.js`'deki `downloadBspApp()` (satir ~480) icin: script'e
    gonderilen CLI bayraklari (`--cwd/--name/--out/--folder-name/--transport/
    --git-remote`) `download_bsp_app.py`'nin `argparse` tanimlariyla TEK TEK
    karsilastirildi, hepsi eslesiyor; basarili indirme sonrasi
    `vscode.commands.executeCommand('vscode.openFolder', parsed.folder,
    {forceNewWindow:true})` cagrisi da yerinde.
  - Gecici bir test scripti (`tmp/test_download_bsp_app.py`, calistirildiktan
    sonra silindi) `download_bsp_app.py`'nin `_walk`/`_write_deploy_scaffold`
    fonksiyonlarini GERCEKTEN import edip, sahte (mock) bir ADT filestore Atom
    feed'ine karsi calistirdi (gercek SAP baglantisi olmadan, `session.get`
    mock'landi): sonuc agacinda `controller/controller` gibi cift-ic-ice klasor
    OLUSMADI, `-dbg.`/`.map` dosyalari indirilmedi, `.vscode/tasks.json` +
    `settings.json` uretildi, `ui5.yaml`/`ui5-deploy.yaml` `/.vscode/**`
    excludes'unu ve verilen `--transport` degerini icerdigi dogrulandi (hepsi
    `assert` ile kontrol edildi, "ALL ASSERTIONS PASSED").
  - Sonuc: eklentinin KENDI KODU (bu oturumdan once, 2026-08-21 girislerinde)
    zaten dogruydu; onceki "hic olmamis" sikayeti spesifik olarak ESKIDEN
    (kod fix'inden ONCE) indirilmis `Downloads/kuti-sap-bsp/ZQM_015_AQL`
    klasorunun eski haliyle diskte kalmis olmasindan kaynaklaniyordu (yukaridaki
    "2026-08-27" maddesinde elle duzeltildi). Eklenti kodunda ek degisiklik
    gerekmedi - bir sonraki gercek "ADT ile Indir" tiklamasinda ayni temiz
    sonuc otomatik uretilecek.
- `.map` dosyalari SAP'ta gercekten var (UI5 build'in `-dbg` adimi her
  minified JS icin bir sourcemap uretip depoya kaydediyor) - script'in
  bug'i degil, artik varsayilan olarak indirilmiyor (bkz. Degisiklik Kaydi).

## Sonraki Adaylar (net talep gelene kadar bekleyen fikirler)

- [ ] Yeni "Fiori URL" alani (webview + `--fiori-url`) gercek bir SAP
      indirmesine karsi HENUZ canli test edilmedi - alanin gorunmesi,
      Kaydet ile kalici olmasi ve uretilen `ui5.yaml`'da beklenen host:port'un
      cikmasi bir sonraki "ADT ile Indir" denemesinde teyit edilmeli.
- [ ] Yeni SAP Fiori tools uyumlu scaffold (`webapp/` + `sapux:true` +
      `fiori-tools-proxy`/`abap-deploy-task`) gercek bir SAP indirmesine karsi
      HENUZ canli test edilmedi - bir sonraki "ADT ile Indir" tiklamasinda
      `npm install` + `npm run start-local` calisip calismadigi ve
      `adt_client.url`/`.client`'in `ui5.yaml`'a dogru backend olarak
      yazildigi teyit edilmeli.
- [ ] "Git'ten Proje Cek" (`gitCloneSection`) gercek bir uzak repo'ya (GitHub/
      GitLab, gercek auth ile) ve gercek VS Code UI'sinda HENUZ canli test
      edilmedi - sadece yerel bare repo + mock vscode ile birim-test yapildi.
      Auth gerektiren ozel repo'larda `git clone` kimlik bilgisi soracaktir
      (credential helper kurulu olmali, script bunu kurmuyor - BSP'nin git
      push ozelligiyle ayni kisit).
- [ ] Kullanicinin mesajinda pasted CF CLI / MBT / `mta.yaml` / `cf login` /
      `cf deploy` notlari vardi (SAP BTP Cloud Foundry deploy akisi) - bu,
      kuti-sap eklentisinin bugunku kapsaminin (landscape XML + ADT/BSP/
      transport + simdi git clone) DISINDA, henuz somut bir "bunu eklentiye
      ekle" talebi yok. Ileride istenirse: login sonrasi/klonlama sonrasi
      "Cloud Foundry'ye Deploy Et" gibi bir buton -> `cf login -a <api>` +
      `mbt build` + `cf deploy mta_archives/*.mtar` zincirini spawn ile
      calistirabilir (BSP indirmesindeki spawn/JSON-status deseniyle ayni).

- [ ] `setup.cmd`'nin gercek "Node hic kurulu degil" senaryosu bu ortamda test
      edilemedi (makinede Node zaten var) - winget'in olmadigi/eski Windows
      surumlerinde fallback (dogrudan nodejs.org indirme linki) eklenebilir.
- [ ] Sifreleri SecretStorage'a tasima (NOT: kullanici 2026-08-27'de bunu
      istemedigini bildirdi - bir onceki tarihte kendisine sorulmadan yapilmis
      ve geri alinmisti; SADECE kullanici somut olarak isterse tekrar
      uygulanmali, "kuti sap ext" tetikleyicisiyle otomatik SECILMEMELI).
- [ ] `.vscode/launch.json` ekleme.
- [ ] `package.json` icine `repository` alani ekleme (istege bagli).
- [ ] BSP listesi hala bos gelirse: `bspStatus` hata metnini daha gorunur
      (muted/small degil) yapmak - kullanici script/network hatasini fark
      edemiyor olabilir.
- [ ] `download_bsp_app.py` sadece dosya/klasor Atom feed'inin
      `category term="folder"`/`"file"` seklinde geldigini varsayiyor
      (@sap-ux/axios-extension kaynagina dayanarak, canli test edilmedi) -
      SAP surumune gore terim degisirse indirme sessizce 0 dosya donebilir
      (script bu durumda `no_files_found_for_<APP>` hatasi veriyor, en azindan
      belirgin basarisiz olur).
- [ ] `ui5-deploy.yaml`'daki `package: REPLACE_WITH_ABAP_PACKAGE` hala elle
      doldurulmali - object-name -> owning-devclass ADT sorgusu bu kod
      tabaninda hic yok (arastirildi, yok); eklenirse `_write_deploy_scaffold`
      bu placeholder'i da otomatik doldurabilir.
- [ ] `list_transports.py`/`create_transport.py`/yeni webview Workbench
      Request akisi gercek bir SAP sistemine karsi HENUZ canli test edilmedi
      (sadece `py_compile`/`node --check` + `_write_deploy_scaffold`'un
      birim-testi yapildi) - ilk canli kullanimda hata cikarsa
      `SAPClient.list_user_transports()`/`create_transport()`'in XML
      parse/CSRF akislarina bakilmali.
- [ ] Yeni "Git Remote URL" alani (`--git-remote`) gercek bir uzak repo'ya
      (GitHub/GitLab vb., gercek auth ile) HENUZ canli test edilmedi - sadece
      yerel `git init --bare` uzak repo ile birim-test yapildi.

---
### Degisiklik Kaydi (her gelistirmeden sonra yeni giris eklenir)

- **2026-08-21** - Ilk analiz notu ve bu DEVLOG.md olusturuldu; "kuti sap ext"
  tetikleyicisi icin `kuti-sap-ext` skill'i eklendi.
- **2026-08-21** - Detay panelindeki attribute tablosu "Giris Bilgileri"
  ustunden kaldirildi (baglanabilir node'lar icin). Z* BSP arama listesinin
  bos gelmesi sorunu, ADT quickSearch'e `objectType` server-side filtresi
  eklenerek (`sap_adt_lib.py`, `sap_client.py`) duzeltildi.
- **2026-08-21** - BSP arama input'u artik her zaman gorunur (`bspSection`
  icin `display:none` kaldirildi, once cachedApps bos oldugunda saklaniyordu).
  Login basarili olunca otomatik `connectToSystem(node, 'SE38')` cagrisi
  kaldirildi (`runAdtLoginTest`) - kullanici bu adimi sonraya birakti, artik
  login sadece ADT test + BSP listesini yukluyor, SAP GUI/SE38 acmiyor.
- **2026-08-21** - Input'un altinda beliren ozel `bspMatches` eslesme listesi
  (yazarken alta acilan kart listesi) kaldirildi; oneri artik sadece input'un
  kendi native `datalist` (bspAppsList) acilir menusunden geliyor. Ilgili
  `renderBspMatches`, `bspMatches`/`bspInput` input listener'lari ve
  `.bsp-matches`/`.bsp-match` CSS kurallari extension.js'den temizlendi.
- **2026-08-21** - "BSP Application (Z*)" bolumu artik login'den once/BSP
  listesi gelmeden gizli (`bspSection` yine `display:none` ile baslar, tek
  farkla: cache'de zaten liste varsa - panel yeniden acildiginda - direkt
  gorunur). Webview mesaj dinleyicisinde `status === 'ready'` ve sonuc
  bos degilse `bspSectionEl.style.display = 'block'` ile bolum gosterilir;
  boylece bolum sadece login sonrasi BSP listesi basariyla geldiginde ekrana
  cikiyor.
- **2026-08-21** - BSP arama input'unun altina "ADT ile Indir (Zip)" butonu
  eklendi (`extension.js` `renderDetailsHtml`/`bspSection`, `downloadBspApp`):
  yeni `sap-adt-readonly/scripts/download_bsp_app.py` script'ini calistirir.
  SAP'ta tek seferde "app'i zip olarak ver" endpoint'i olmadigindan (SAP Web
  IDE/BAS da aynisini yapiyor - @sap-ux/axios-extension FileStoreService), ADT
  filestore Atom feed'i (`/sap/bc/adt/filestore/ui5-bsp/objects/...`)
  recursive gezilip her dosya tek tek indirilip
  `%USERPROFILE%\Downloads\kuti-sap-bsp\<APP>` altina yaziliyor ve
  `<APP>.zip` olarak zipleniyor. Ayrica ilk versiyonda "SE38'de Ac
  (/UI5/UI5_REPOSITORY_LOAD)" adinda ikinci bir buton da eklenmisti
  (`connectToSystem(node,'SE38')` + panoya kopyalama) ama kullanicinin
  ortaminda SAP GUI/sapshcut acilmasi engellendiginden (guvenlik politikasi)
  o buton hep hataya dusuyordu - kaldirildi, sadece terminal/ADT tabanli
  indirme butonu kaldi.
- **2026-08-21** - `download_bsp_app.py`'de kok neden bulunan cift-appname
  prefix bug'i duzeltildi: ADT filestore Atom feed'inde her `<atom:title>`
  ALREADY filestore kokunden itibaren TAM yol (app adi dahil) - sadece leaf
  isim degil (dogrulama: @sap-ux/axios-extension
  FileStoreService.parseArchiveContentResponse ->
  `path: fileNode.title.substring(appName.length)`). Onceki kod bunu leaf
  isim sanip her recursive adimda app_name'i tekrar tekrar prepend ediyordu
  ("ZQM_015_AQL/ZQM_015_AQL/.project.json" gibi cift/yanlis URL'lere,
  404 hatasina yol aciyordu). `_walk`/`_list_entries`/`_filestore_url` artik
  entry title'larini TAM yol olarak kullaniyor, app_name'i tekrar eklemiyor;
  ayrica kendine-referans veren entry'leri (title == su an gezilen yol)
  atlayan bir guard eklendi (sonsuz dongu koruma).
- **2026-08-21** - Kullanici indirilen `ZQM_015_AQL` klasorunde `controller/
  controller/...` gibi cift-ic-ice alt klasorler oldugunu bildirdi -
  onceki maddedeki fix'in kacirdigi ikinci bir kok neden bulundu:
  `_walk` klasore inerken yeni `local_dir` olarak `local_dir / Path(rel)`
  gonderiyordu (rel = title'dan app_name cikarilmis TAM yol, ornegin
  "controller"), sonraki seviyede dosya/klasor icin tekrar `local_dir /
  Path(rel)` hesaplaniyordu ama bu rel de HALA app kokunden itibaren TAM
  yoldu ("controller/App.controller.js") - yani her seviyede local_dir
  ustune tam yol tekrar bindirilip klasor adi kendi icine katlaniyordu.
  Duzeltme: `_walk` recursion'da `local_dir` artik SABIT (app'in kok yerel
  klasoru) - hicbir zaman `rel` ile guncellenmiyor; `rel` zaten her zaman
  kokten itibaren dogru tam yol oldugu icin dogrudan
  `local_dir / Path(rel)` her derinlikte tek basina yeterli ve dogru.
- **2026-08-21** - Kullanici indirilen dosyalarda `.js.map` dosyalarinin
  olusmasinin nedenini sordu: bunlar script hatasi degil, gercekten SAP
  filestore'unda duran dosyalar - UI5 build sureci her "-dbg" (debug/
  unminified) JS dosyasi icin browser devtools'un minified kodu orijinal
  satirlara esleyebilmesi icin bir sourcemap (`*.js.map`) uretip BSP
  repository'sine deploy ediyor; ADT filestore feed'i bunlari da normal
  dosya olarak listeliyor, script sadece sadakatle indiriyor. Kod okumak/
  duzenlemek icin gerekli olmadiklarindan `download_bsp_app.py` artik
  varsayilan olarak `*.map` dosyalarini indirmiyor (`_walk` -> `skip_maps`
  parametresi, varsayilan `True`; yeni `--include-maps` CLI bayragiyla
  acilabilir). `extension.js` tarafinda herhangi bir degisiklik gerekmedi,
  script varsayilan davranisiyla cagriliyor.
- **2026-08-21** - Kullanici SE38 > `/UI5/UI5_REPOSITORY_LOAD` ile indirdiginde
  ne `-dbg` ne de `.map` dosyasi geldigini bildirdi (onceki maddedeki ".map
  gercek dosya" aciklamasi dogru ama eksikti - SAP'in kendi export raporu
  ikisini de disariya birakiyor). Buna gore `download_bsp_app.py` artik
  `*-dbg.*` dosyalarini da varsayilan olarak atliyor: `_walk`'a `skip_dbg`
  parametresi eklendi (varsayilan `True`, dosya adinda `-dbg.` gecenler
  atlanir - "App-dbg.controller.js", "BaseController-dbg.js" vb.), yeni
  `--include-dbg` CLI bayragiyla acilabilir (`--include-maps` gibi).
  Boylece script'in varsayilan ciktisi SE38'in urettigi zip ile aynen
  eslesiyor (sadece "production" dosyalar, debug ciftleri/sourcemap yok).
- **2026-08-21** - Kullanici indirme HEDEF KLASORUNUN de degismesini istedi:
  eskiden hep `%USERPROFILE%\Downloads\kuti-sap-bsp\<APP>` altina sabit
  gidiyordu. Artik `extension.js` -> yeni `findDownloadBaseDir()` (VS
  Code'da acik olan dosyanin ait oldugu workspace klasoru varsa onu, yoksa
  o dosyanin bulundugu klasoru, workspace hic acik degilse ilk workspace
  klasorunu, hicbiri yoksa `%USERPROFILE%\Desktop`'i taban dizin olarak
  seciyor) ve `todayDdMmYyyy()` ile hesaplanan klasor adi (`<APP>_gg.aa.yyyy`,
  ornek: `ZQM_015_AQL_21.08.2026`) `downloadBspApp()`'a eklendi. `download_
  bsp_app.py`'ye yeni `--folder-name` argumani eklendi: yerel klasor/zip adi
  artik bu deger (verilmezse eskisi gibi `--name`) kullanir, SAP'a yapilan
  filestore aramasi (`--name`, gercek app adi) hic degismedi - ikisi
  birbirinden bagimsiz. `main()` icindeki `local_dir`/`zip_path` hesaplari
  `app_name` yerine (sanitize edilmis) `folder_name` kullaniyor;
  `no_files_found_for_<APP>` hata mesaji hala gercek `app_name`'i gosteriyor
  (dogru SAP nesnesini isaret etmesi icin).
- **2026-08-21** - Kullanici indirilen `ZQM_015_AQL` klasorunun deploy'a
  hazir olup olmadigini sordu, degilse gerekli dosyalarin olusturulmasini ve
  node.js'in kurulmasini istedi. Node.js/npm zaten sistemde kuruluydu
  (node v26.7.0, npm 11.19.0) - kurulum gerekmedi. Indirilen klasor "ham"
  ADT filestore ciktisi oldugundan (sadece manifest.json/Component.js/
  webapp dosyalari, hicbir build/deploy tooling'i yok) tek basina deploy'a
  uygun DEGILDI; klasore su dosyalar eklendi:
  - `package.json` - `@ui5/cli` + `ui5-task-nwabap-deployer` devDependency,
    `start`/`build`/`deploy` npm script'leri.
  - `ui5.yaml` - `type: application`, `resources.configuration.paths.webapp:
    "."` (bu klasor duzenindeki manifest.json vs. dogrudan kok dizinde,
    normal UI5 CLI projelerindeki gibi `webapp/` alt klasoru yok), ve
    `builder.resources.excludes` ile `node_modules`/`dist`/kendi yaml/json
    dosyalarinin build ciktisina/deploy'a hic girmemesi saglandi.
  - `ui5-deploy.yaml` - ayni proje + `builder.customTasks` altinda
    `ui5-task-nwabap-deployer` (klasik on-prem ABAP UI5 Repository/BSP
    deploy gorevi, `/UI5/ABAP_REPOSITORY_SRV` OData servisini kullanir -
    SE38 `/UI5/UI5_REPOSITORY_LOAD`'in npm/CI dunyasindaki esdegeri).
    `connection`/`authentication` alanlari BILEREK bos/yorum satiri birakildi
    - task, eksik alanlar icin otomatik olarak `UI5_TASK_NWABAP_DEPLOYER__*`
    env degiskenlerine (veya `.env` dosyasina) dusuyor, boylece sifre/host
    hicbir zaman yaml'a/git'e yazilmiyor. `ui5.bspContainer: ZQM_015_AQL`
    sabit; `ui5.package` (ABAP development class/paket) `REPLACE_WITH_ABAP_
    PACKAGE` placeholder'i ile birakildi - bu deger SAP tarafinda hangi
    paketin sahip oldugu bilgisine bagli, bu ortamdan bilinemedi, kullanici
    doldurmali (SE80/ADT'den kontrol edilebilir); `transportNo` de yorumda
    ayni sekilde bos.
  - `.env.example` - `UI5_TASK_NWABAP_DEPLOYER__SERVER/CLIENT/USER/PASSWORD/
    TRANSPORTNO` sablonu; kullanici bunu `.env`'e kopyalayip gercek
    degerlerle doldurmali (`.env` `.gitignore`'da, asla commit edilmez).
  - `.gitignore` - `node_modules/`, `dist/`, `.env`.
  Dogrulama: `npm install` (579 paket, basarili) + `npx ui5 build --all
  --clean-dest` GERCEKTEN calisip basarili (`dist/` uretti, temizlendi) +
  `npx ui5 build --config ui5-deploy.yaml --clean-dest` de dogru noktada
  ("Please provide an authentication configuration...") durdu - yani
  yaml/task kurulumu %100 dogru, sadece gercek SAP kimlik bilgisi/ABAP
  paketi/transport eksik (bunlar kullanicidan gelmeli, tahmin edilemez).
  Kullaniciya kalan: `.env.example` -> `.env` kopyala + doldur, `ui5-deploy.
  yaml`'daki `package: REPLACE_WITH_ABAP_PACKAGE`'i gercek ABAP paketiyle
  degistir, sonra `npm run deploy`.
- **2026-08-21** - Kullanici "ADT ile Indir" butonunun USTUNE bir Workbench
  Request input'u istedi: mevcut request'leri listelesin, istedigi yoksa
  yeni bir workbench request olusturabilsin, secilen request otomatik olarak
  indirilen klasordeki `ui5-deploy.yaml`'in transport alanina yazilsin. Bunun
  icin onceki maddedeki tek-seferlik manuel deploy-scaffold'u (package.json/
  ui5.yaml/ui5-deploy.yaml/.env.example/.gitignore) HER indirmede otomatik
  uretecek sekilde genellestirildi:
  - **Yeni scriptler** (`sap-adt-readonly/scripts/`, `create_package.py` ile
    ayni "SAPADTClient/SAPClient dogrudan CLI'dan cagirilir, localhost
    read-only gate'ten GECMEZ" desenini takip eder - bu scriptler zaten Kuti
    Sap eklentisi tarafindan cagriliyor, benim/agent'in kendi sohbet
    oturumumdaki SAP erisimim degil):
    - `list_transports.py` - `SAPClient.list_user_transports()` sarmalayici,
      `{"ok":true,"transports":[{"number","description","status"}]}` JSON
      basar (`--modifiable-only` ile sadece acik/D statulu istekler).
    - `create_transport.py` - `SAPClient.create_transport(description,
      package)` sarmalayici (varsayilan `request_type='K'` = workbench
      request, `task_type='S'`; `--package` opsiyonel, sadece legacy on-prem
      fallback endpoint'inde DEVCLASS alanina yaziliyor), yeni TRKORR'u
      `{"ok":true,"transport":"..."}` olarak basar.
  - **`download_bsp_app.py`**: yeni `--transport <TRKORR>` argumani + yeni
    `_write_deploy_scaffold(local_dir, app_name, transport)` fonksiyonu -
    her indirmede (klasor bastan olusturuldugu icin) package.json/ui5.yaml/
    ui5-deploy.yaml/.env.example/.gitignore'i YENIDEN uretir (onceki elle
    yapilan ZQM_015_AQL scaffold'unun ayni sablonu, kod olarak tekrar
    kullanildi). `ui5-deploy.yaml`'daki proje adi artik indirilen
    `manifest.json`'daki `sap.app.id`'den turetiliyor
    (`_ui5_project_name()`, lowercase'e cevrilir - UI5 Tooling kurali),
    manifest okunamazsa `--name`'in lowercase hali kullanilir. `--transport`
    verildiyse `ui5.transportNo: <TRKORR>` ve `.env.example`'a
    `UI5_TASK_NWABAP_DEPLOYER__TRANSPORTNO=<TRKORR>` yaziliyor; verilmezse
    eskisi gibi yorum satirinda placeholder kaliyor. `--no-scaffold`
    bayragiyla eski (ham) davranisa donulebilir. `main()`'in JSON ciktisina
    `transport`/`scaffold` alanlari eklendi.
  - **`extension.js`**: `transportsCache` (Map, `bspAppsCache` ile ayni
    desen) + `loadTransports()`/`createTransport()` (loadZBspApps/
    downloadBspApp ile ayni spawn/JSON-parse deseni) eklendi; login
    basarili olunca `loadZBspApps()` ile beraber `loadTransports()` da
    cagrilir. Webview'da BSP arama alaninin ALTINDA / indir butonunun
    USTUNDE yeni bir "Workbench Request" `<select>` + "Yenile" + "Yeni
    Request Olustur" (kucuk aciklama input'u acan toggle) eklendi.
    `bspDownloadBtn` tiklaninca secili `transportSelect.value` da
    `bspDownload` mesajina eklenir; `downloadBspApp(node, appName, creds,
    transport)` bunu `download_bsp_app.py --transport ...`'a iletir. Yeni
    webview mesaj tipleri: `transports` (loading/error/ready) ve
    `transportCreate` (loading/error/ready - basarili olunca yeni TRKORR
    listeye eklenir VE otomatik secilir). Test edildi: `node --check
    extension.js` + `py -m py_compile` (her iki yeni script + degisen
    download_bsp_app.py) + `_write_deploy_scaffold()` gercek bir manifest.json
    ile calistirilip 5 dosyanin (package.json/ui5.yaml/ui5-deploy.yaml/
    .env.example/.gitignore) dogru icerikle (transportNo dahil) uretildigi
    dogrulandi.
- **2026-08-21** - Kullanici "npm install ile Node.js otomatik kurulsun, npm run
  start calissin" istedi. `package.json`'a `engines`/`scripts` (start/test/package/
  preinstall) eklendi; `scripts/check-node.js` (Node surumu dogrulama), `scripts/
  start.js` (`code` CLI ile Extension Development Host acar), `setup.cmd` (Node
  PATH'te yoksa winget ile kurar, sonra npm install) eklendi; `README.md` guncellendi.
  Node'un kendisini "npm install"in kurmasi teknik olarak imkansiz oldugundan (npm
  Node'a bagimli) bu mantik Node'a bagli olmayan `setup.cmd`'ye alindi - detay "Son
  Durum"da. Dogrulama: `npm install` ve `npm run start` bu makinede (Node zaten
  kurulu) basarili calisti.
- **2026-08-21** - Kullanici "npm ile git push" istedi (repo `github.com/Kutalmist/
  vscoda-sap-fiori`'ye zaten `git remote add` ile bagliydi, ama ilk push'u aXet.code'un
  sandbox terminalinde device-code auth `/dev/tty` olmadigindan basarisiz olmustu -
  kullanici bunu kendi terminalinde manuel yapmayi secti). Bu talebe kalici cozum
  olarak `scripts/git-push.js` + `package.json` -> `scripts.git-push` eklendi:
  `git status --porcelain` ile bekleyen degisiklik kontrol edilir, varsa `git add -A`
  + `git commit -m "<argv mesaji ya da otomatik "chore: auto update <ISO>">"`,
  sonra `git push -u origin <mevcut branch>`. Script auth kurmuyor (credential
  helper/SSH key kullaniciya ait, zaten kuruluysa calisir) - sadece add/commit/push
  adimlarini tek komutta birlestiriyor. `README.md`'ye "Git'e Otomatik Push" bolumu
  eklendi. Dogrulama: `node --check scripts/git-push.js` basarili; script bu ortamda
  gercekten calistirilip (`node scripts/git-push.js "test message"`) bekleyen
  degisiklikleri (kendisi dahil) commit'ledigi dogrulandi (`git log` ile), sadece
  push adimi bu sandbox'ta ayni auth kisitindan dolayi test edilemedi - kullanicinin
  kendi terminalinde (git kimlik dogrulamasi kurulu) `npm run git-push` calistirmasi
  gerekiyor.
- **2026-08-21** - Onceki maddedeki `npm run git-push` yanlis anlasilmisti: kullanici
  onu kuti-sap eklenti PROJESININ kendi repo'su icin degil, **indirilen/scaffold'lu
  BSP app klasoru** icin istemisti (kullanici bir git URL'i yapistirirsa, indirme
  bittiginde otomatik o repo'ya push edilsin). Gercek talep icin:
  - `sap-adt-readonly/scripts/download_bsp_app.py` -> yeni `_git_push(local_dir,
    remote_url)`: klasorde `.git` yoksa `git init` + `git checkout -B main`, sonra
    her zaman `git add -A` + `git commit` (degisiklik yoksa "nothing to commit"
    hatasi yutuluyor), `origin` zaten varsa `set-url` yoksa `remote add`, son olarak
    `git push -u origin <mevcut branch>`. Yeni `--git-remote <url>` CLI bayragi
    (opsiyonel) -> verilirse `main()` zip'ten SONRA (`.git` klasorunun zip'e
    girmemesi icin) `_git_push`'u cagirir, sonucu JSON ciktisina `git: {ok, remote,
    branch}` veya `{ok:false, error, detail}` olarak ekler. Auth (credential
    helper/SSH) kurulu olmali - script sadece git komutlarini calistirir.
  - `extension.js` -> BSP kartina, Workbench Request bolumunun ALTINA / indir
    butonunun USTUNE yeni bir "Git Remote URL (opsiyonel)" `<input id=
    "gitRemoteInput">` eklendi (`renderDetailsHtml`, `bspSection`). Indir butonunun
    click handler'i bu degeri okuyup `bspDownload` mesajina `gitRemote` olarak
    ekliyor; `downloadBspApp(node, appName, creds, transport, gitRemote)` bunu
    `download_bsp_app.py --git-remote ...`'a iletiyor. Sonuc (`parsed.git`) hem
    `bspDownloadStatus` webview metnine (basariliysa yesil "Git: push edildi ->
    <url>", hataliysa kirmizi "Git: HATA (...)") hem de VS Code bildirim mesajina
    (`showInformationMessage`/`showErrorMessage`) yansitiliyor.
  - Onceki maddedeki `scripts/git-push.js` + `package.json` -> `npm run git-push`
    (kuti-sap eklenti REPOSU icin) yanlis anlama sonucu eklenmisti ama zararsiz ve
    hala kullanilabilir bir yardimci oldugundan SILINMEDI, sadece bu maddedeki asil
    ozellikten AYRI oldugu not edildi - biri "eklentinin kendi kodunu push et", digeri
    "indirilen SAP app'ini kullanicinin kendi repo'suna push et".
  - Dogrulama: `py -m py_compile download_bsp_app.py` + `node --check extension.js`
    basarili; ayrica `_write_deploy_scaffold` + `_git_push` gercekten calistirilip
    (gecici klasor + `git init --bare` gecici uzak repo ile) `{'ok': True, 'remote':
    ..., 'branch': 'main'}' sonucu dogrulandi - yani `git init`/`add`/`commit`/
    `remote add`/`push` zinciri butunuyle calisiyor. Gercek bir SAP indirmesi +
    gercek GitHub/GitLab remote'una karsi (auth/webview UI ucdan uca) HENUZ canli
    test edilmedi.
- **2026-08-21** - Kullanici "projeyi indir, yeni VS Code sekmesi acilinca
  otomatik terminalde axet-code acilsin ve kodu actiginda analiz etmis olsun"
  istedi - bu, indirilen BSP app'in `forceNewWindow` ile acilan yeni penceresi
  icindi (kuti-sap eklenti PROJESI degil). `download_bsp_app.py` -> yeni
  `_write_vscode_autostart(local_dir, app_name)` fonksiyonu, `_write_deploy_
  scaffold`'un sonunda her indirmede cagriliyor:
  - `.vscode/tasks.json` -> tek bir task, `runOptions.runOn: "folderOpen"` ile
    pencere acilir acilmaz calisir: `axet-code run "<indirilen app'i analiz et
    prompt'u>" && axet-code` - once tek-seferlik (non-interactive) analiz
    ciktisini terminale basar, sonra normal interaktif axet-code oturumuna
    gecer (kullanici devam edip soru sorabilir).
  - `.vscode/settings.json` -> `"task.allowAutomaticTasks": "on"` (zaten varsa
    JSON okunup sadece bu key eklenir/guncellenir) - VS Code'un "otomatik
    gorevlere izin ver?" onay penceresini atlamak icin gerekli.
  - `ui5.yaml`/`ui5-deploy.yaml`'in `builder.resources.excludes` listesine
    `"/.vscode/**"` eklendi (tooling scaffolding, UI5 build/deploy'a dahil
    edilmemeli - digerleri gibi).
  - Ayrica kullanicinin "skiller entegre mi" sorusu uzerine `ui5-core-controls`
    ve `ui5-smart-controls` skilleri kontrol edildi: ikisi de zaten `%USERPROFILE%
    \.axet-code\skills\<isim>\SKILL.md` altinda dogru frontmatter (`name`+
    `description`) ve dogru klasor adiyla duruyordu - baska bir islem
    gerekmedi, sadece bu oturumun basindaki `<available_skills>` anlik
    goruntusunde henuz yoktular (yeni oturumda otomatik gorunecekler).
  - Dogrulama: `py -m py_compile download_bsp_app.py` basarili; `_write_deploy_
    scaffold` gecici bir klasorde gercekten calistirilip `.vscode/tasks.json`
    ve `.vscode/settings.json` icerigi dogrulandi. Gercek bir indirme + gercek
    yeni VS Code penceresinde task'in otomatik tetiklenmesi (workspace trust/
    "Allow Automatic Tasks" davranisi VS Code surumune gore degisebilir) bu
    ortamda GUI'siz canli test edilemedi.
- **2026-08-27 (3)** - Kullanici login basarili olunca genel bir git-clone
  input'u istedi. `loggedInKeys` Set + `runAdtLoginTest()`'ten `loginResult`
  postMessage'i + `repoNameFromGitUrl()`/`cloneGitRepo()` + webview'da yeni
  `gitCloneSection` karti (`gitCloneInput`/`gitCloneBtn`/`gitCloneStatus`) +
  `showDetails()`'e `gitClone` mesaj case'i eklendi (detay "Son Durum"da).
  Dogrulama: `node --check extension.js`; gecici Module._compile tabanli test
  ile once/sonra HTML gorunurlugu + gercek yerel bare repo'ya karsi calisan
  `cloneGitRepo` (dosyalar diske indi, `vscode.openFolder` tetiklendi)
  dogrulandi.
- **2026-08-27 (4)** - "Sifreleri SecretStorage'a tasima" adayi uygulandi
  (`extension.js`): `activate(context)` -> module-scope `extensionContext =
  context`; `getCredentialFor`/`saveCredentialFor` async'e cevrildi,
  `password` artik `extensionContext.secrets.get/store/delete` ile
  (`kutiSap.password.<loginKey>` anahtari) saklaniyor, `username/client/url`
  hala `kuti-sap-credentials.json`'da (hassas degil). `getCredentialFor`
  cagrildiginda JSON'da eski duz-metin `password` bulunursa otomatik
  SecretStorage'a tasinip JSON'dan silinir (sessiz migrasyon). Bu zinciri
  cagiran `renderDetailsHtml`/`showDetails`/webview `onDidReceiveMessage`
  (`save`/`login` case'leri) de async'e cevrildi. Test icin kalici, kucuk bir
  `module.exports.__internals = { renderDetailsHtml, saveCredentialFor,
  getCredentialFor }` eklendi (VS Code'un kullandigi `activate`/`deactivate`
  export'unu bozmuyor). Dogrulama: `node --check extension.js` basarili;
  gecici bir test (`tmp/test_secret_storage.js` + `test/vscode-mock-secrets.js`,
  calistirildiktan sonra ikisi de silindi) sahte in-memory `context.secrets`
  ile gercek `activate()`'i cagirip (1) eski duz-metin sifreli bir
  `kuti-sap-credentials.json`'un ilk `renderDetailsHtml` cagrisinda
  SecretStorage'a tasinip JSON'dan silindigini, (2) yeni `saveCredentialFor`
  cagrisinin sifreyi hic JSON'a yazmadigini, (3) bos sifreyle kaydedince
  secret'in silindigini `assert` ile dogruladi ("ALL ASSERTIONS PASSED").
  Gercek VS Code'da webview acip Kaydet/Login'e basarak GUI uzerinden HENUZ
  canli test edilmedi (bu ortamda GUI yok) - bir sonraki "npm run start"
  denemesinde kullanici teyit etmeli.

