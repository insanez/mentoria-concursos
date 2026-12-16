// Cria (ou redefine a senha de) um usuário direto no D1.
// Uso:
//   node scripts/create-user.mjs --local  mentor voce@email.com "Seu Nome" "senha-forte"
//   node scripts/create-user.mjs --remote mentor voce@email.com "Seu Nome" "senha-forte"
// O primeiro mentor precisa ser criado assim; os alunos o mentor cadastra pelo painel.
import { execFileSync } from 'node:child_process';
import { randomUUID, webcrypto } from 'node:crypto';

const [where, role, email, fullName, password] = process.argv.slice(2);
if (
  !['--local', '--remote'].includes(where) ||
  !['mentor', 'student'].includes(role) ||
  !email ||
  !fullName ||
  !password
) {
  console.error(
    'Uso: node scripts/create-user.mjs --local|--remote mentor|student email "Nome" "senha"',
  );
  process.exit(1);
}
const minLength = role === 'mentor' ? 8 : 4;
if (password.length < minLength) {
  console.error(`A senha precisa ter ao menos ${minLength} caracteres.`);
  process.exit(1);
}

// Mesmo formato de worker/crypto.ts: pbkdf2$<iterações>$<salt>$<hash>
const ITERATIONS = 100_000;
const salt = webcrypto.getRandomValues(new Uint8Array(16));
const key = await webcrypto.subtle.importKey(
  'raw',
  new TextEncoder().encode(password),
  'PBKDF2',
  false,
  ['deriveBits'],
);
const bits = await webcrypto.subtle.deriveBits(
  { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS },
  key,
  256,
);
const b64 = (u8) => Buffer.from(u8).toString('base64');
const hash = `pbkdf2$${ITERATIONS}$${b64(salt)}$${b64(new Uint8Array(bits))}`;

const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
const sql =
  `INSERT INTO users (id, role, full_name, email, password_hash) VALUES (${q(randomUUID())}, ${q(role)}, ${q(fullName)}, ${q(email.trim().toLowerCase())}, ${q(hash)}) ` +
  'ON CONFLICT (email) DO UPDATE SET role = excluded.role, full_name = excluded.full_name, password_hash = excluded.password_hash;';

execFileSync(
  'npx',
  ['wrangler', 'd1', 'execute', 'mentoria-concursos', where, '--command', sql],
  { stdio: 'inherit', shell: process.platform === 'win32' },
);
console.log(`Usuário ${email} (${role}) pronto.`);
