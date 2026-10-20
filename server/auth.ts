import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { DatabaseSync } from 'node:sqlite';

const scrypt = promisify(scryptCallback) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>;
export type Role = 'admin' | 'viewer';
export interface Account { username: string; role: Role; createdAt: string }
const sessionDays = 7;
const digest = (token: string) => createHash('sha256').update(token).digest('hex');

// Login accounts for the public address. Passwords are stored as salted scrypt hashes and
// sessions as hashes of random tokens, so neither can be read back from the database.
export class Accounts {
  db: DatabaseSync;
  constructor(db: DatabaseSync) {
    this.db = db;
    db.exec(`CREATE TABLE IF NOT EXISTS accounts (username TEXT PRIMARY KEY, role TEXT NOT NULL, passwordHash TEXT NOT NULL, createdAt TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions (tokenHash TEXT PRIMARY KEY, username TEXT NOT NULL REFERENCES accounts(username) ON DELETE CASCADE, expiresAt TEXT NOT NULL);`);
  }
  async add(username: string, password: string, role: Role) {
    if (!/^[a-z0-9][a-z0-9_.-]{1,31}$/.test(username)) throw new Error('用户名只能用 2–32 位小写字母、数字、点、横线或下划线');
    if (role !== 'admin' && role !== 'viewer') throw new Error('角色只能是 admin 或 viewer');
    if (this.db.prepare('SELECT 1 FROM accounts WHERE username=?').get(username)) throw new Error(`账号 ${username} 已存在`);
    this.db.prepare('INSERT INTO accounts VALUES (?,?,?,?)').run(username, role, await hash(password), new Date().toISOString());
  }
  async setPassword(username: string, password: string) {
    if (!this.db.prepare('SELECT 1 FROM accounts WHERE username=?').get(username)) throw new Error(`账号 ${username} 不存在`);
    this.db.prepare('UPDATE accounts SET passwordHash=? WHERE username=?').run(await hash(password), username);
    this.db.prepare('DELETE FROM sessions WHERE username=?').run(username);
  }
  remove(username: string) {
    this.db.prepare('DELETE FROM sessions WHERE username=?').run(username);
    return this.db.prepare('DELETE FROM accounts WHERE username=?').run(username).changes > 0;
  }
  list(): Account[] { return this.db.prepare('SELECT username, role, createdAt FROM accounts ORDER BY username').all() as unknown as Account[]; }
  async login(username: string, password: string): Promise<Account | null> {
    const row = this.db.prepare('SELECT * FROM accounts WHERE username=?').get(username);
    // Hash even for unknown names so response time does not reveal which accounts exist.
    const ok = await check(password, row ? String(row.passwordHash) : `scrypt$${'0'.repeat(32)}$${'0'.repeat(128)}`);
    return row && ok ? { username: String(row.username), role: row.role as Role, createdAt: String(row.createdAt) } : null;
  }
  createSession(username: string, now = Date.now()) {
    const token = randomBytes(32).toString('base64url');
    this.db.prepare('DELETE FROM sessions WHERE expiresAt<?').run(new Date(now).toISOString());
    this.db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(digest(token), username, new Date(now + sessionDays * 86400000).toISOString());
    return token;
  }
  session(token: string | undefined, now = Date.now()): Account | null {
    if (!token) return null;
    const row = this.db.prepare('SELECT a.username, a.role, a.createdAt, s.expiresAt FROM sessions s JOIN accounts a USING(username) WHERE s.tokenHash=?').get(digest(token));
    return row && String(row.expiresAt) > new Date(now).toISOString() ? { username: String(row.username), role: row.role as Role, createdAt: String(row.createdAt) } : null;
  }
  endSession(token: string | undefined) { if (token) this.db.prepare('DELETE FROM sessions WHERE tokenHash=?').run(digest(token)); }
}

async function hash(password: string) {
  if (typeof password !== 'string' || password.length < 8) throw new Error('密码至少 8 位');
  // At least two kinds of: upper-case letters, lower-case letters, digits, symbols.
  const kinds = [/[A-Z]/, /[a-z]/, /[0-9]/, /[^A-Za-z0-9]/].filter(kind => kind.test(password)).length;
  if (kinds < 2) throw new Error('密码需包含大写字母、小写字母、数字、符号中的至少两种');
  if (password.length > 200) throw new Error('密码最多 200 位');
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${(await scrypt(password, salt, 64)).toString('hex')}`;
}
async function check(password: string, stored: string) {
  const [kind, salt, expected] = stored.split('$');
  if (kind !== 'scrypt' || !salt || !expected || typeof password !== 'string' || password.length > 200) return false;
  const actual = await scrypt(password, Buffer.from(salt, 'hex'), 64);
  const wanted = Buffer.from(expected, 'hex');
  return actual.length === wanted.length && timingSafeEqual(actual, wanted);
}

// Five failures within 15 minutes lock both the address and the username for 15 minutes.
export class LoginLimiter {
  failures = new Map<string, number[]>();
  private recent(key: string, now: number) { const list = (this.failures.get(key) || []).filter(t => now - t < 15 * 60000); this.failures.set(key, list); return list; }
  blocked(ip: string, username: string, now = Date.now()) { return this.recent(`ip:${ip}`, now).length >= 5 || this.recent(`user:${username}`, now).length >= 5; }
  fail(ip: string, username: string, now = Date.now()) { for (const key of [`ip:${ip}`, `user:${username}`]) this.recent(key, now).push(now); }
  clear(username: string) { this.failures.delete(`user:${username}`); }
}

// A read-only account may only read (and log out); every other request is refused on the server.
export function canWrite(role: Role, method: string, url: string) {
  if (role === 'admin') return true;
  if (['GET', 'HEAD'].includes(method)) return true;
  return method === 'POST' && url.split('?')[0] === '/api/logout';
}
