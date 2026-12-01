const crypto = require('crypto');

const token = crypto.randomBytes(32).toString('base64url');
const hash = crypto.createHash('sha256').update(token).digest('hex');

process.stdout.write(`TOKEN=${token}\n`);
process.stdout.write(`TOKEN_HASH=${hash}\n`);
process.stdout.write('Conserva il TOKEN in modo sicuro e inserisci solo TOKEN_HASH nel file JSON.\n');
