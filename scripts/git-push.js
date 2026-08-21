const { spawnSync } = require('child_process');
const path = require('path');

const projectDir = path.resolve(__dirname, '..');

function run(args) {
  return spawnSync('git', args, { cwd: projectDir, encoding: 'utf8' });
}

const status = run(['status', '--porcelain']);
if (status.error) {
  console.error('git komutu calistirilamadi:', status.error.message);
  process.exit(1);
}

const hasChanges = status.stdout.trim().length > 0;

if (hasChanges) {
  const add = run(['add', '-A']);
  if (add.status !== 0) {
    console.error(add.stderr || 'git add basarisiz.');
    process.exit(1);
  }

  const message = process.argv.slice(2).join(' ') || `chore: auto update ${new Date().toISOString()}`;
  const commit = run(['commit', '-m', message]);
  if (commit.status !== 0) {
    console.error(commit.stderr || commit.stdout || 'git commit basarisiz.');
    process.exit(1);
  }
  console.log(commit.stdout.trim());
} else {
  console.log('Degisiklik yok, commit atlanip direkt push deneniyor.');
}

const branch = run(['rev-parse', '--abbrev-ref', 'HEAD']).stdout.trim() || 'main';
const push = spawnSync('git', ['push', '-u', 'origin', branch], {
  cwd: projectDir,
  stdio: 'inherit',
  shell: true,
});

if (push.error) {
  console.error('git push calistirilamadi:', push.error.message);
  process.exit(1);
}

process.exit(push.status || 0);
