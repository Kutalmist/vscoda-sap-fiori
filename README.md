# Kuti Sap

VS Code eklentisi: `SAPUILANDSCAPE.xml` dosyasini okur ve icerigini Activity Bar'daki
**Kuti Sap** panelinde renkli bir agac (tree) yapisinda gosterir.

## Ozellikler

- Activity Bar'da "Kuti Sap" ikonu ve panel
- Acilista otsomatik olarak su konumlari kontrol eder:
  - `%APPDATA%\SAP\Common\SAPUILANDSCAPE.xml`
  - Acik workspace klasorlerinin kokunde `SAPUILANDSCAPE.xml`
- Panel basligindaki butonlarla:
  - **Landscape Dosyasi Ac** (`kutiSap.openLandscape`) - manuel dosya secimi
  - **Yenile** (`kutiSap.refresh`) - dosyayi yeniden okur
- Her XML elemani, etiketine gore renkli bir ikonla gosterilir
  (Service, Router, Messageserver, System, Workspace, vb.)
- Elemanlarin attribute'lari satirin yaninda ve tooltip'te gorunur

## Kurulum

- Node.js kurulu degilse: `setup.cmd` calistir (winget ile Node.js LTS'i otomatik kurar, sonra
  `npm install`'u calistirir).
- Node.js zaten kuruluysa: `npm install` yeterli (bagimlilik yok, sadece Node surumunu dogrular).

## Calistirma / Test (gelistirme modu)

- `npm run start` -> VS Code CLI (`code`) ile bu klasoru "Extension Development Host" olarak acar
  (VS Code'da `code` komutunun PATH'te olmasi gerekir: Ctrl+Shift+P ->
  "Shell Command: Install 'code' command in PATH").
- Alternatif (manuel): Bu klasoru VS Code ile ac (`code kuti-sap`), `F5` tusuna bas.
- Ikisinde de: sol Activity Bar'da **Kuti Sap** ikonuna tikla, gerekirse panel basligindan
  klasor ikonuna tiklayip `SAPUILANDSCAPE.xml` dosyasini sec.
- `npm test` -> `test/print-tree.js` ile ornek XML agacini konsola yazdirir (VS Code'a bagimsiz).

## Git'e Otomatik Push

Degisiklikleri tek komutla commit + push etmek icin:

```bash
npm run git-push -- "commit mesajin"
```

- Bekleyen degisiklik varsa `git add -A` + `git commit -m "<mesaj>"` yapar (mesaj
  verilmezse otomatik "chore: auto update <tarih>" kullanilir), sonra mevcut branch'i
  `origin`'e push eder.
- Bekleyen degisiklik yoksa commit adimini atlar, direkt push dener.
- Git kimlik dogrulamasi (credential helper / SSH key) sistemde zaten kurulu olmali;
  bu script sadece `git add`/`commit`/`push` calistirir, auth kurmaz.

## Paketleme (opsiyonel)

VSIX paketi olusturup baska bir VS Code'a kurmak icin:

```bash
npm install -g @vscode/vsce
vsce package
```

Olusan `.vsix` dosyasini VS Code'da **Extensions: Install from VSIX...** ile kurabilirsin.

## Dosya Yapisi

- `package.json` - eklenti manifesti (komutlar, view, activity bar)
- `extension.js` - eklenti giris noktasi, TreeDataProvider
- `xmlParser.js` - bagimliliksiz, hafif XML parser
- `resources/icon.svg` - activity bar ikonu
