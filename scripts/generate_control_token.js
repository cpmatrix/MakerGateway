const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const readline = require('readline');

function normalizeUserName(name) {
  if (typeof name !== 'string' || !name.trim()) {
    throw new Error('Il nome utente non puo essere vuoto.');
  }
  return name.trim();
}

async function readExistingIds(filePath) {
  let content;
  try {
    content = await fs.readFile(filePath, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return new Set();
    throw new Error('Impossibile leggere config/control_users.json.');
  }
  let config;
  try {
    config = JSON.parse(content);
  } catch (_) {
    throw new Error('JSON non valido in config/control_users.json.');
  }
  if (!config || !Array.isArray(config.users) ||
      config.users.some((user) => !user || typeof user.id !== 'string')) {
    throw new Error('Lista users non valida in config/control_users.json.');
  }
  return new Set(config.users.map((user) => user.id));
}

function generateUserId(existingIds, randomInt = crypto.randomInt) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let id;
  do {
    id = '';
    for (let index = 0; index < 8; index += 1) {
      id += alphabet[randomInt(alphabet.length)];
    }
  } while (existingIds.has(id));
  return id;
}

function generateCredentials(name, existingIds = new Set(), baseUrl = process.env.CONTROL_BASE_URL || 'http://192.168.101.125:3000') {
  const normalizedName = normalizeUserName(name);
  const id = generateUserId(existingIds);
  const token = crypto.randomBytes(32).toString('base64url');
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  const personalLink = `${baseUrl.replace(/\/+$/, '')}/control?token=${token}`;
  const user = { id, name: normalizedName, enabled: true, tokenHash: hash, allowedControls: [] };
  return { token, hash, personalLink, user };
}

async function runInteractive() {
  process.stdout.write('\nMakerGateway Universal Remote \u2013 Generatore token\n');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  let cancelled = false;
  const cancel = () => {
    cancelled = true;
    rl.close();
  };
  rl.on('SIGINT', cancel);
  process.on('SIGINT', cancel);
  let name;
  try {
    process.stdout.write('Inserisci il nome utente: ');
    for await (const line of rl) {
      try {
        name = normalizeUserName(line);
        break;
      } catch (error) {
        process.stdout.write(`${error.message}\nInserisci il nome utente: `);
      }
    }
  } finally {
    rl.close();
    process.removeListener('SIGINT', cancel);
  }
  if (cancelled || !name) {
    process.stdout.write('\nOperazione annullata. Nessun file modificato.\n');
    process.exitCode = 130;
    return;
  }

  const existingIds = await readExistingIds(path.join(__dirname, '..', 'config', 'control_users.json'));
  const { token, hash, personalLink, user } = generateCredentials(name, existingIds);
  process.stdout.write('\n\n=== Utente ===\n');
  process.stdout.write(`Nome utente: ${user.name}\nID: ${user.id}\n`);
  process.stdout.write('\n=== Token personale ===\n');
  process.stdout.write(`TOKEN=${token}\n`);
  process.stdout.write('\n=== Hash SHA-256 ===\n');
  process.stdout.write(`TOKEN_HASH=${hash}\n`);
  process.stdout.write('\n=== Link personale ===\n');
  process.stdout.write(`${personalLink}\n`);
  process.stdout.write('\n=== Record utente per config/control_users.json ===\n');
  process.stdout.write(`${JSON.stringify(user, null, 2)}\n`);
  process.stdout.write('\n=== Configurazione e sicurezza ===\n');
  process.stdout.write('1. Aggiungi il record alla lista users in config/control_users.json.\n');
  process.stdout.write('2. Inserisci in allowedControls solo gli identificativi dei pulsanti autorizzati; [] non concede accessi ai pulsanti.\n');
  process.stdout.write('3. Salva solo TOKEN_HASH nel JSON e aggiorna il file con sostituzione atomica, senza riavviare PM2.\n');
  process.stdout.write('4. Invia il link personale tramite un canale sicuro; utilizzalo solo via HTTPS o rete privata protetta/VPN.\n');
  process.stdout.write('Nessun file modificato. Non salvare TOKEN o link personale in file o log persistenti.\n');
}

if (require.main === module) {
  runInteractive().catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}

module.exports = { normalizeUserName, readExistingIds, generateUserId, generateCredentials };
