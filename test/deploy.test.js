const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const deployScript = fs.readFileSync(path.join(__dirname, '..', 'deploy.sh'), 'utf8');
const rsync = spawnSync('which', ['rsync'], { encoding: 'utf8' }).stdout.trim();

function fixture(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-test-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const local = path.join(dir, 'local');
  const remote = path.join(dir, 'remote');
  const bin = path.join(dir, 'bin');
  const log = path.join(dir, 'calls.jsonl');
  function write(relative, content) {
    const file = path.join(dir, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
  write('local/deploy.sh', deployScript);
  for (const [file, content] of Object.entries({
    'server.js': 'new server', 'package.json': '{"name":"test"}',
    'routes/control.routes.js': 'new routes', 'services/control.service.js': 'new service',
    'scripts/generate_control_token.js': 'new generator',
    'config/app.config.js': 'local defaults', 'config/controls.example.json': '{"controls":[]}',
    'cache_sync.txt': 'local cache',
    'public/control/index.html': 'new index', 'public/control/style.css': 'new style',
    'public/control/app.js': 'new-app', 'public/control/.public-asset': 'hidden public file'
  })) write(`local/${file}`, content);
  for (const [file, content] of Object.entries({
    'server.js': 'old server', '.env': 'keep environment',
    'config/app.config.js': 'keep production settings',
    'config/control_users.json': '{"users":[]}',
    'config/controls.json': '{"controls":[],"note":"keep operational controls"}',
    'cache_sync.txt': 'keep production cache',
    'sentinel.txt': 'keep outside public/control',
    'public/other-app/index.html': 'keep other app',
    'public/control/index.html': 'old index', 'public/control/app.js': 'old-app',
    'public/control/sw.js': 'obsolete worker', 'public/control/manifest.webmanifest': 'obsolete manifest',
    'public/control/icons/icon-512.png': 'obsolete icon', 'public/control/.obsolete': 'obsolete hidden file'
  })) write(`remote/${file}`, content);
  for (const root of [local, remote]) {
    fs.utimesSync(path.join(root, 'public/control/app.js'), 1600000000, 1600000000);
  }
  const mock = `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const args = process.argv.slice(2);
const command = path.basename(process.argv[1]);
const production = '/opt/MakerGateway/MakerGateway';
const map = value => value.replace('root@192.168.101.125:', '').split(production).join(process.env.TEST_REMOTE);
fs.appendFileSync(process.env.TEST_LOG, JSON.stringify({ command, args }) + '\\n');
function run(program, arguments_, input) {
  const result = spawnSync(program, arguments_, { input, encoding: 'utf8' });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  process.exit(result.status === null ? 1 : result.status);
}
if (command === 'rsync') {
  const mapped = [...args];
  mapped[mapped.length - 1] = map(mapped[mapped.length - 1]);
  const result = spawnSync(process.env.TEST_RSYNC, mapped, {
    stdio: 'inherit', env: { ...process.env, PATH: process.env.TEST_ORIGINAL_PATH }
  });
  process.exit(result.status === null ? 1 : result.status);
} else if (command === 'scp') {
  const destination = map(args[args.length - 1]);
  fs.mkdirSync(destination, { recursive: true });
  for (const source of args.slice(0, -1)) fs.copyFileSync(source, path.join(destination, path.basename(source)));
} else if (command === 'ssh') {
  const input = fs.readFileSync(0, 'utf8');
  if (args[1] === 'sh') {
    run('sh', args.slice(2).map(map), map(input));
  } else if (args.length > 1) {
    run('sh', ['-ec', map(args.slice(1).join(' '))]);
  } else if (!input.includes('pm2 restart')) {
    run('sh', ['-s'], map(input));
  }
}
`;
  for (const command of ['ssh', 'scp', 'rsync']) {
    write(`bin/${command}`, mock);
    fs.chmodSync(path.join(bin, command), 0o755);
  }
  return {
    local, remote, log,
    run(args = []) {
      return spawnSync('bash', [path.join(local, 'deploy.sh'), ...args], {
        cwd: dir,
        env: {
          ...process.env, PATH: `${bin}:${process.env.PATH}`,
          TEST_REMOTE: remote, TEST_LOG: log, TEST_RSYNC: rsync, TEST_ORIGINAL_PATH: process.env.PATH
        },
        encoding: 'utf8', timeout: 10000
      });
    },
    calls() {
      return fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
    }
  };
}

function snapshot(root) {
  const files = {};
  function visit(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(file);
      else files[path.relative(root, file)] = fs.readFileSync(file, 'base64');
    }
  }
  visit(root);
  return files;
}

test('deploy dry-run reports stale assets without changing files or restarting services', { skip: !rsync && 'rsync is required' }, (t) => {
  const deployment = fixture(t);
  const before = snapshot(deployment.remote);
  const result = deployment.run(['--dry-run']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /sw\.js/);
  assert.match(result.stdout, /icons/);
  assert.deepEqual(snapshot(deployment.remote), before);
  const calls = deployment.calls();
  assert.deepEqual(calls.map((call) => call.command), ['ssh', 'rsync']);
  assert.ok(calls[1].args.includes('--delete'));
  assert.ok(calls[1].args.includes('--dry-run'));
});

test('deploy mirrors public/control exactly and preserves operational data and other applications', { skip: !rsync && 'rsync is required' }, (t) => {
  const deployment = fixture(t);
  const before = snapshot(deployment.remote);
  const result = deployment.run();
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(snapshot(path.join(deployment.remote, 'public/control')), snapshot(path.join(deployment.local, 'public/control')));
  for (const file of ['.env', 'config/app.config.js', 'config/control_users.json', 'config/controls.json', 'cache_sync.txt', 'sentinel.txt', 'public/other-app/index.html']) {
    assert.equal(fs.readFileSync(path.join(deployment.remote, file), 'base64'), before[file], `${file} must be preserved`);
  }
  assert.equal(fs.readFileSync(path.join(deployment.remote, 'server.js'), 'utf8'), 'new server');
  const deletions = deployment.calls().filter((call) => call.args.includes('--delete'));
  assert.equal(deletions.length, 2);
  assert.ok(deletions[0].args.includes('--dry-run'));
  assert.ok(!deletions[1].args.includes('--dry-run'));
  for (const call of deletions) {
    assert.equal(call.args[call.args.length - 1], 'root@192.168.101.125:/opt/MakerGateway/MakerGateway/public/control/');
  }
});

test('missing, incomplete or symlinked sources and unexpected destinations stop before any remote command', (t) => {
  for (const scenario of ['missing', 'incomplete', 'symlinked-source', 'wrong-destination']) {
    const deployment = fixture(t);
    if (scenario === 'missing') fs.renameSync(path.join(deployment.local, 'public/control'), path.join(deployment.local, 'public/control-backup'));
    if (scenario === 'incomplete') fs.unlinkSync(path.join(deployment.local, 'public/control/index.html'));
    if (scenario === 'symlinked-source') {
      const source = path.join(deployment.local, 'public/control');
      const elsewhere = path.join(deployment.local, 'public/control-backup');
      fs.renameSync(source, elsewhere);
      fs.symlinkSync(elsewhere, source);
    }
    if (scenario === 'wrong-destination') {
      fs.writeFileSync(path.join(deployment.local, 'deploy.sh'), deployScript.replace('REMOTE_DIR="/opt/MakerGateway/MakerGateway"', 'REMOTE_DIR="/opt/other"'));
    }
    const result = deployment.run();
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Errore:/);
    assert.equal(deployment.calls().length, 0);
  }
});

test('remote symlinks are rejected before any rsync deletion', (t) => {
  const deployment = fixture(t);
  const control = path.join(deployment.remote, 'public/control');
  const protectedDirectory = path.join(deployment.remote, 'public/protected');
  fs.renameSync(control, protectedDirectory);
  fs.symlinkSync(protectedDirectory, control);
  const before = snapshot(protectedDirectory);
  const result = deployment.run(['--dry-run']);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /percorso remoto public\/control\/ non sicuro/);
  assert.deepEqual(snapshot(protectedDirectory), before);
  assert.deepEqual(deployment.calls().map((call) => call.command), ['ssh']);
});
