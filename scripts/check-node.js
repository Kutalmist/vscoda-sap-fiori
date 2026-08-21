const REQUIRED_MAJOR = 16;

const major = parseInt(process.versions.node.split('.')[0], 10);
if (major < REQUIRED_MAJOR) {
  console.error(
    `Kuti Sap icin Node.js >= ${REQUIRED_MAJOR} gerekli, su an ${process.version} kurulu.\n` +
    'Windows: setup.cmd calistir (winget ile otomatik kurar) veya https://nodejs.org adresinden LTS surumu kur.'
  );
  process.exit(1);
}
