const { spawnSync } = require('child_process');
const path = require('path');

const projectDir = path.resolve(__dirname, '..');

function findCodeCli() {
  const lookup = process.platform === 'win32' ? 'where' : 'which';
  const names = process.platform === 'win32' ? ['code.cmd', 'code'] : ['code'];
  for (const name of names) {
    const found = spawnSync(lookup, [name], { encoding: 'utf8' });
    if (found.status === 0 && found.stdout.trim()) {
      return found.stdout.trim().split(/\r?\n/)[0];
    }
  }
  const fallback = 'C:\\Program Files\\Microsoft VS Code\\bin\\code.cmd';
  return process.platform === 'win32' && require('fs').existsSync(fallback) ? fallback : null;
}

const codeCli = findCodeCli();

if (!codeCli) {
  console.error(
    'VS Code komut satiri araci ("code") bulunamadi.\n' +
    'VS Code icinde Ctrl+Shift+P -> "Shell Command: Install \'code\' command in PATH" calistir, ' +
    've bu scripti tekrar calistir; ya da bu klasoru VS Code ile acip F5 (Run Extension) tusuna bas.'
  );
  process.exit(1);
}

const quote = (s) => (process.platform === 'win32' ? '"' + s + '"' : s);

const result = spawnSync(
  quote(codeCli),
  ['--extensionDevelopmentPath=' + quote(projectDir), '--new-window', quote(projectDir)],
  { stdio: 'inherit', shell: true }
);

if (result.error) {
  console.error('VS Code baslatilamadi:', result.error.message);
  process.exit(1);
}
