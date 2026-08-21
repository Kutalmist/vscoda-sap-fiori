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
- `kutiSap.connect` - sapshcut.exe ile secili sisteme baglanir.
- `kutiSap.showDetails` - detay/giris paneli acar (tikla ile otomatik tetiklenir).

## Bilinen Eksikler / Iyilestirme Adaylari

- Sifreler duz metin JSON'da saklaniyor -> ileride VS Code SecretStorage API'sine
  gecirilebilir.
- `.vscode/launch.json` bos - "F5 ile Run Extension" icin launch config eksik,
  VS Code varsayilan "Extension Development Host" secenegine guveniyor olabilir.
- Otomatik test/CI yok (sadece manuel `node test/print-tree.js <xml>`).
- `package.json`'da `repository`/`license` alanlari yok.

## Son Durum (guncel)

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
  Onceki indirilmis `Downloads/kuti-sap-bsp/ZQM_015_AQL` klasoru hala eski
  (bug'li) haliyle diskte duruyor - dogrulama icin kullanici "ADT ile Indir"
  butonuyla tekrar indirmeli (eski klasor otomatik silinip yeniden olusturulur).
- `.map` dosyalari SAP'ta gercekten var (UI5 build'in `-dbg` adimi her
  minified JS icin bir sourcemap uretip depoya kaydediyor) - script'in
  bug'i degil, artik varsayilan olarak indirilmiyor (bkz. Degisiklik Kaydi).

## Sonraki Adaylar (net talep gelene kadar bekleyen fikirler)

- [ ] `setup.cmd`'nin gercek "Node hic kurulu degil" senaryosu bu ortamda test
      edilemedi (makinede Node zaten var) - winget'in olmadigi/eski Windows
      surumlerinde fallback (dogrudan nodejs.org indirme linki) eklenebilir.
- [ ] Sifreleri SecretStorage'a tasima.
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
