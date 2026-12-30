import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const inputPath = path.join(rootDir, 'data', 'dossier.private.json');
const outputPath = path.join(rootDir, 'encrypted-payload.js');

const passphrase = process.env.MIRROR_PASSPHRASE;
if (!passphrase || passphrase.length < 6) {
  console.error('Error: Please provide MIRROR_PASSPHRASE (at least 6 chars).');
  process.exit(1);
}

const rawJson = fs.readFileSync(inputPath, 'utf8');
// Validate JSON
JSON.parse(rawJson);

const iterations = 150000;
const salt = crypto.randomBytes(16);
const iv = crypto.randomBytes(12);
const key = crypto.pbkdf2Sync(passphrase, salt, iterations, 32, 'sha256');

const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
const encrypted = Buffer.concat([cipher.update(rawJson, 'utf8'), cipher.final()]);
const authTag = cipher.getAuthTag();
// WebCrypto AES-GCM expects ciphertext || authTag concatenated
const combined = Buffer.concat([encrypted, authTag]);

const envelope = {
  v: 1,
  alg: 'AES-256-GCM',
  kdf: 'PBKDF2-SHA256',
  iterations,
  salt: salt.toString('base64'),
  iv: iv.toString('base64'),
  ciphertext: combined.toString('base64'),
  builtAt: new Date().toISOString()
};

const jsContent = `/* Encrypted dossier payload (AES-256-GCM + PBKDF2-SHA256). No plaintext personal data is stored in this repository. */
window.__MIRROR_PAYLOAD__ = ${JSON.stringify(envelope, null, 2)};
`;

fs.writeFileSync(outputPath, jsContent, 'utf8');
console.log(`Encrypted payload written to ${outputPath} (${combined.length} bytes ciphertext).`);
