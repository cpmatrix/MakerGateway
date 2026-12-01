const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { normalizeUserName, readExistingIds, generateUserId, generateCredentials } = require('../scripts/generate_control_token');

const scriptPath = require.resolve('../scripts/generate_control_token');

for (const { name, baseUrl, expectedBaseUrl } of [
  { name: 'default base URL', expectedBaseUrl: 'http://192.168.101.125:3000' },
  { name: 'custom base URL', baseUrl: 'https://gateway.example.com', expectedBaseUrl: 'https://gateway.example.com' },
  { name: 'custom base URL with trailing slash', baseUrl: 'https://gateway.example.com/', expectedBaseUrl: 'https://gateway.example.com' }
]) {
  test(`token generator prints credentials, link and unprivileged user with ${name}`, () => {
    const env = { ...process.env };
    delete env.CONTROL_BASE_URL;
    if (baseUrl !== undefined) env.CONTROL_BASE_URL = baseUrl;
    const result = spawnSync(process.execPath, [scriptPath], {
      env, encoding: 'utf8', input: '  Mario Rossi  \n', timeout: 5000
    });

    assert.equal(result.status, 0);
    assert.equal(result.stderr, '');
    const output = result.stdout;
    assert.ok(output.includes('MakerGateway Universal Remote \u2013 Generatore token'));
    const tokenMatch = output.match(/^TOKEN=([A-Za-z0-9_-]{43})$/m);
    const hashMatch = output.match(/^TOKEN_HASH=([a-f0-9]{64})$/m);
    assert.ok(tokenMatch, 'complete 32-byte token must be printed');
    assert.ok(hashMatch, 'complete SHA-256 hash must be printed');
    const token = tokenMatch[1];
    const hash = hashMatch[1];
    assert.ok(hash === crypto.createHash('sha256').update(token).digest('hex'), 'hash must match the generated token');
    assert.ok(output.split('\n').includes(`${expectedBaseUrl}/control?token=${token}`), 'personal link must occupy a line without decoration');
    const userMatch = output.match(/^\{\n[\s\S]*?^\}/m);
    assert.ok(userMatch, 'copyable JSON record must be printed');
    const user = JSON.parse(userMatch[0]);
    assert.deepEqual(Object.keys(user), ['id', 'name', 'enabled', 'tokenHash', 'allowedControls']);
    assert.match(user.id, /^[A-Z0-9]{8}$/);
    assert.equal(user.id.length, 8);
    assert.equal(user.name, 'Mario Rossi');
    assert.ok(output.includes(`Nome utente: Mario Rossi\nID: ${user.id}\n`));
    assert.equal(user.enabled, true);
    assert.ok(user.tokenHash === hash, 'JSON record must contain the generated hash');
    assert.deepEqual(user.allowedControls, []);
    assert.ok(!JSON.stringify(user).includes(token), 'JSON record must not contain the original token');
    assert.ok(output.includes('alla lista users in config/control_users.json'));
  });
}

test('user names are trimmed, preserve multiple words and reject empty input', () => {
  assert.equal(normalizeUserName('  Mario Rossi  '), 'Mario Rossi');
  for (const name of ['', ' \t ', null, undefined]) {
    assert.throws(() => normalizeUserName(name), /nome utente non puo essere vuoto/);
  }
});

test('ID generation retries collisions using the complete uppercase alphabet', () => {
  const values = [...Array(8).fill(0), 0, 25, 26, 35, 1, 24, 27, 34];
  let calls = 0;
  const id = generateUserId(new Set(['AAAAAAAA']), (max) => {
    assert.equal(max, 36);
    assert.ok(calls < values.length, 'unexpected extra generation attempt');
    return values[calls++];
  });
  assert.equal(calls, 16);
  assert.equal(id, 'AZ09BY18');
});

test('credential generation is available without interaction', () => {
  const result = generateCredentials('  Mario Rossi  ', new Set(), 'https://gateway.example.com/');
  assert.match(result.user.id, /^[A-Z0-9]{8}$/);
  assert.equal(result.user.name, 'Mario Rossi');
  assert.equal(result.user.enabled, true);
  assert.deepEqual(result.user.allowedControls, []);
  assert.ok(result.user.tokenHash === crypto.createHash('sha256').update(result.token).digest('hex'));
  assert.ok(result.personalLink === `https://gateway.example.com/control?token=${result.token}`);
  assert.throws(() => generateCredentials('   '), /nome utente non puo essere vuoto/);
});

test('local user IDs are loaded without modifying the JSON; missing files are optional and invalid files fail explicitly', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'control-token-test-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const filePath = path.join(dir, 'control_users.json');
  assert.deepEqual(await readExistingIds(filePath), new Set());
  const content = JSON.stringify({ users: [{ id: 'AAAAAAAA' }, { id: 'AZ09BY18' }] });
  await fs.writeFile(filePath, content);
  assert.deepEqual(await readExistingIds(filePath), new Set(['AAAAAAAA', 'AZ09BY18']));
  assert.equal(await fs.readFile(filePath, 'utf8'), content);
  await fs.writeFile(filePath, '{invalid');
  await assert.rejects(readExistingIds(filePath), /JSON non valido/);
  await fs.writeFile(filePath, '{"users":[null]}');
  await assert.rejects(readExistingIds(filePath), /Lista users non valida/);
});

test('interactive generator repeats the prompt after an empty name', () => {
  const result = spawnSync(process.execPath, [scriptPath], {
    input: '   \n Mario Rossi \n', encoding: 'utf8', timeout: 5000
  });
  assert.equal(result.status, 0);
  assert.ok(result.stdout.includes('Il nome utente non puo essere vuoto.'));
  assert.equal(result.stdout.split('Inserisci il nome utente: ').length - 1, 2);
  assert.ok(result.stdout.includes('Nome utente: Mario Rossi\n'));
});

test('end of input cancels without generating credentials', () => {
  const result = spawnSync(process.execPath, [scriptPath], {
    input: '', encoding: 'utf8', timeout: 5000
  });
  assert.equal(result.status, 130);
  assert.ok(result.stdout.includes('Operazione annullata.'));
  assert.ok(!result.stdout.includes('TOKEN='));
});

test('SIGINT cancels the interactive prompt without generating credentials', async () => {
  const child = spawn(process.execPath, [scriptPath], { stdio: ['pipe', 'pipe', 'pipe'] });
  let output = '';
  let stderr = '';
  let interrupted = false;
  const timer = setTimeout(() => child.kill('SIGTERM'), 5000);
  try {
    const exited = new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', (code, signal) => resolve({ code, signal }));
    });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    child.stdout.on('data', (chunk) => {
      output += chunk.toString();
      if (!interrupted && output.includes('Inserisci il nome utente: ')) {
        interrupted = true;
        child.kill('SIGINT');
      }
    });
    const result = await exited;
    assert.equal(result.code, 130);
    assert.equal(result.signal, null);
    assert.equal(stderr, '');
    assert.ok(output.includes('Operazione annullata.'));
    assert.ok(!output.includes('TOKEN='));
  } finally {
    clearTimeout(timer);
    child.stdin.destroy();
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
  }
});
