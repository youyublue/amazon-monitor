import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { DatabaseSync } from 'node:sqlite';

const scrypt = promisify(scryptCallback) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>;
import { appTabs, isBuiltInRole, passwordMinimum, permissionKeys, roleLabels, roles, type BuiltInRole, type AppTab, type Permission, type Permissions, type Role, type TabAccess } from '../shared/roles.ts';
export { permissionKeys, permissionLabels, roleLabels, roles, type Permission, type Permissions, type Role } from '../shared/roles.ts';
const defaults: Record<BuiltInRole, Partial<Permissions>> = {
  super_admin: Object.fromEntries(permissionKeys.map(k => [k, true])) as Permissions,
  admin: { export: true, add: true, edit: true, remove: true, collect: true, notifications: true, accounts: true },
  member: { export: true, add: false, edit: false, remove: false, collect: false, notifications: false, accounts: false },
};
const legacyLogisticsPermissions: Partial<Record<Permission, Permission>> = {
  logisticsEdit: 'edit',
  logisticsExport: 'export',
  logisticsSync: 'collect',
};
export interface Account { username: string; role: Role; createdAt: string; disabled?: boolean; lastLoginAt?: string | null }
export interface LoginRecord { at: string; username: string; ip: string; success: boolean }
const sessionDays = 7;
const digest = (token: string) => createHash('sha256').update(token).digest('hex');
const isCustomRole = (value: unknown): value is `role_${string}` => typeof value === 'string' && /^role_[a-f0-9]{24}$/.test(value);
type RoleAccess = Record<Role, { label: string; tabs: TabAccess }>;

// The permission a request needs (null: any signed-in account). Unknown writes need 'unknown',
// which only a super admin has, so a new endpoint is never open by accident.
export function permissionFor(method: string, urlPath: string, body: Record<string, unknown> | undefined): Permission | 'unknown' | null {
  const p = urlPath.split('?')[0].replace(/\/+$/, '').toLowerCase();
  // Collection settings and the LingXing config (even reading it) are for the super admin only.
  if (p === '/api/settings' && method !== 'GET' || p === '/api/sales/rules' && method !== 'GET' || p === '/api/sales/lingxing') return 'unknown';
  if (method === 'GET' || method === 'HEAD') return p === '/api/export' ? 'export' : null;
  if (method === 'POST' && p === '/api/offsite/brief/read') return null;
  if (p === '/api/login' || p === '/api/logout' || p === '/api/account/password') return null;
  if (p === '/api/products' || p === '/api/reviews/targets' || p === '/api/reviews/targets/import-own') return 'add';
  if (/^\/api\/products\/[a-z0-9]{10}$/.test(p)) return body?.removed === true ? 'remove' : 'edit';
  if (/^\/api\/reviews\/targets\/[a-z0-9]{10}$/.test(p)) return method === 'DELETE' ? 'remove' : 'edit';
  if (p === '/api/aliexpress/settings') return 'unknown';
  if (p === '/api/aliexpress/products') return 'add';
  if (/^\/api\/aliexpress\/products\/\d+$/.test(p)) return method === 'DELETE' ? 'remove' : 'edit';
  if (/^\/api\/aliexpress\/(?:runs|verify)(?:\/|$)/.test(p)) return 'collect';
  if (p === '/api/offsite/brands' || p === '/api/offsite/entries') return 'add';
  if (/^\/api\/offsite\/brands\/\d+$/.test(p)) return 'edit';
  if (method === 'PUT' && p === '/api/logistics/book') return 'logisticsEdit';
  if (method === 'POST' && p === '/api/logistics/sync') return 'logisticsSync';
  if (p === '/api/offsite/scan' || p === '/api/offsite/slickdeals/inspect') return 'collect';
  if (p === '/api/sales/refresh') return 'collect';
  if (/^\/api\/(?:runs|reviews\/runs)(?:\/|$)/.test(p) || p === '/api/browser/open' || p === '/api/reviews/browser/open' || /^\/api\/reviews\/targets\/[a-z0-9]{10}\/image$/.test(p)) return 'collect';
  if (p === '/api/review-events/read') return 'notifications';
  if (p === '/api/accounts' || p.startsWith('/api/accounts/')) return 'accounts';
  return 'unknown';
}

// Both product-image folders supply images to the sales page.
export function tabsForPath(path: string): AppTab[] {
  let decoded = path;
  try { decoded = decodeURIComponent(path); } catch { /* Express handles malformed paths. */ }
  const p = decoded.toLowerCase();
  if (/^\/api\/reviews(?:\/|$)/.test(p)) return ['reviews'];
  if (/^\/(?:thumb\/)?review-product-images(?:\/|$)/.test(p)) return ['reviews', 'sales'];
  if (/^\/api\/sales(?:\/|$)/.test(p)) return ['sales'];
  if (/^\/api\/offsite(?:\/|$)/.test(p)) return ['offsite'];
  if (/^\/api\/logistics(?:\/|$)/.test(p)) return ['logistics'];
  if (/^\/(?:thumb\/)?product-images(?:\/|$)/.test(p)) return ['overview', 'sales'];
  if (/^\/api\/(?:dashboard|products|history|evidence|runs|browser|export|settings|aliexpress)(?:\/|$)/.test(p)) return ['overview'];
  return [];
}

// Login accounts. Passwords are salted scrypt hashes and sessions hashes of random tokens,
// so neither can be read back from the database.
export class Accounts {
  db: DatabaseSync;
  constructor(db: DatabaseSync) {
    this.db = db;
    db.exec(`CREATE TABLE IF NOT EXISTS accounts (username TEXT PRIMARY KEY, role TEXT NOT NULL, passwordHash TEXT NOT NULL, createdAt TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions (tokenHash TEXT PRIMARY KEY, username TEXT NOT NULL REFERENCES accounts(username) ON DELETE CASCADE, expiresAt TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS login_log (id INTEGER PRIMARY KEY, at TEXT NOT NULL, username TEXT NOT NULL, ip TEXT NOT NULL, success INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS login_log_at ON login_log(at);
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);`);
    const columns = new Set(db.prepare('PRAGMA table_info(accounts)').all().map(r => String(r.name)));
    if (!columns.has('disabled')) db.exec('ALTER TABLE accounts ADD COLUMN disabled INTEGER NOT NULL DEFAULT 0');
    if (!columns.has('lastLoginAt')) db.exec('ALTER TABLE accounts ADD COLUMN lastLoginAt TEXT');
    // Before three levels existed: admin -> super admin, read-only viewer -> member.
    if (!db.prepare("SELECT 1 FROM meta WHERE key='roles-v2'").get()) {
      db.exec("UPDATE accounts SET role='super_admin' WHERE role='admin'; UPDATE accounts SET role='member' WHERE role='viewer'; INSERT INTO meta VALUES ('roles-v2','true')");
    }
  }
  private row(username: string) { return this.db.prepare('SELECT * FROM accounts WHERE username=?').get(username); }
  private superAdmins() { return Number(this.db.prepare("SELECT COUNT(*) AS n FROM accounts WHERE role='super_admin' AND disabled=0").get()?.n || 0); }
  private keepLastSuperAdmin(username: string) {
    if (this.row(username)?.role === 'super_admin' && !this.row(username)?.disabled && this.superAdmins() <= 1) throw new Error('不能移除、停用或降级最后一个超级管理员');
  }
  async add(username: string, password: string, role: Role) {
    if (!/^[a-z0-9][a-z0-9_.-]{1,31}$/.test(username)) throw new Error('用户名只能用 2–32 位小写字母、数字、点、横线或下划线');
    if (!this.hasRole(role)) throw new Error('角色不存在');
    if (this.row(username)) throw new Error(`账号 ${username} 已存在`);
    this.db.prepare('INSERT INTO accounts(username,role,passwordHash,createdAt) VALUES (?,?,?,?)').run(username, role, await hash(password, role), new Date().toISOString());
  }
  async setPassword(username: string, password: string) {
    const row = this.row(username); if (!row) throw new Error(`账号 ${username} 不存在`);
    this.db.prepare('UPDATE accounts SET passwordHash=? WHERE username=?').run(await hash(password, row.role as Role), username);
    this.db.prepare('DELETE FROM sessions WHERE username=?').run(username);
  }
  async checkPassword(username: string, password: string) { const row = this.row(username); return Boolean(row && await check(password, String(row.passwordHash))); }
  setRole(username: string, role: Role) {
    if (!this.hasRole(role)) throw new Error('角色不存在');
    if (!this.row(username)) throw new Error(`账号 ${username} 不存在`);
    if (role !== 'super_admin') this.keepLastSuperAdmin(username);
    this.db.prepare('UPDATE accounts SET role=? WHERE username=?').run(role, username);
  }
  setDisabled(username: string, disabled: boolean) {
    if (!this.row(username)) throw new Error(`账号 ${username} 不存在`);
    if (disabled) { this.keepLastSuperAdmin(username); this.db.prepare('DELETE FROM sessions WHERE username=?').run(username); }
    this.db.prepare('UPDATE accounts SET disabled=? WHERE username=?').run(Number(disabled), username);
  }
  remove(username: string) {
    this.keepLastSuperAdmin(username);
    this.db.prepare('DELETE FROM sessions WHERE username=?').run(username);
    return this.db.prepare('DELETE FROM accounts WHERE username=?').run(username).changes > 0;
  }
  list(): Account[] {
    return this.db.prepare('SELECT username, role, createdAt, disabled, lastLoginAt FROM accounts ORDER BY username').all()
      .map(r => ({ username: String(r.username), role: r.role as Role, createdAt: String(r.createdAt), disabled: Boolean(r.disabled), lastLoginAt: r.lastLoginAt == null ? null : String(r.lastLoginAt) }));
  }
  async login(username: string, password: string): Promise<Account | null> {
    const row = this.row(username);
    // Hash even for unknown names so response time does not reveal which accounts exist.
    const ok = await check(password, row ? String(row.passwordHash) : `scrypt$${'0'.repeat(32)}$${'0'.repeat(128)}`);
    if (!row || !ok || row.disabled || !this.hasRole(row.role)) return null;
    const at = new Date().toISOString(); this.db.prepare('UPDATE accounts SET lastLoginAt=? WHERE username=?').run(at, username);
    return { username: String(row.username), role: row.role as Role, createdAt: String(row.createdAt), lastLoginAt: at };
  }
  createSession(username: string, now = Date.now()) {
    const token = randomBytes(32).toString('base64url');
    this.db.prepare('DELETE FROM sessions WHERE expiresAt<?').run(new Date(now).toISOString());
    this.db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(digest(token), username, new Date(now + sessionDays * 86400000).toISOString());
    return token;
  }
  session(token: string | undefined, now = Date.now()): Account | null {
    if (!token) return null;
    const row = this.db.prepare('SELECT a.username, a.role, a.createdAt, a.disabled, s.expiresAt FROM sessions s JOIN accounts a USING(username) WHERE s.tokenHash=?').get(digest(token));
    return row && !row.disabled && this.hasRole(row.role) && String(row.expiresAt) > new Date(now).toISOString() ? { username: String(row.username), role: row.role as Role, createdAt: String(row.createdAt) } : null;
  }
  endSession(token: string | undefined) { if (token) this.db.prepare('DELETE FROM sessions WHERE tokenHash=?').run(digest(token)); }

  // Failed and successful logins are kept, so lockouts survive a restart and can be reviewed.
  logLogin(username: string, ip: string, success: boolean, now = Date.now()) {
    this.db.prepare('INSERT INTO login_log(at,username,ip,success) VALUES (?,?,?,?)').run(new Date(now).toISOString(), username.slice(0, 64), ip.slice(0, 64), Number(success));
    this.db.prepare('DELETE FROM login_log WHERE at<?').run(new Date(now - 90 * 86400000).toISOString());
  }
  // Five failures within 15 minutes lock both the address and the username for 15 minutes.
  blocked(ip: string, username: string, now = Date.now()) {
    const since = new Date(now - 15 * 60000).toISOString();
    const count = (column: 'ip' | 'username', value: string) => Number(this.db.prepare(`SELECT COUNT(*) AS n FROM login_log WHERE success=0 AND ${column}=? AND at>?`).get(value, since)?.n || 0);
    return count('ip', ip) >= 5 || count('username', username) >= 5;
  }
  loginLog(limit = 100): LoginRecord[] {
    return this.db.prepare('SELECT at, username, ip, success FROM login_log ORDER BY id DESC LIMIT ?').all(limit).map(r => ({ at: String(r.at), username: String(r.username), ip: String(r.ip), success: Boolean(r.success) }));
  }
  recentFailures(minutes = 60, now = Date.now()) { return Number(this.db.prepare('SELECT COUNT(*) AS n FROM login_log WHERE success=0 AND at>?').get(new Date(now - minutes * 60000).toISOString())?.n || 0); }

  roleAccess(): RoleAccess {
    const row = this.db.prepare("SELECT value FROM meta WHERE key='role-access'").get();
    const saved = row ? JSON.parse(String(row.value)) as Partial<Record<Role, { label: string; tabs?: Partial<TabAccess> }>> : {};
    const builtIns = roles.map(role => [role, {
      label: saved[role]?.label ?? roleLabels[role],
      tabs: Object.fromEntries(appTabs.map(tab => [tab, role === 'super_admin' || (saved[role]?.tabs?.[tab] ?? true)])),
    }] as const);
    const custom = Object.keys(saved).filter(isCustomRole).map(role => [role, {
      label: saved[role]!.label,
      tabs: Object.fromEntries(appTabs.map(tab => [tab, saved[role]?.tabs?.[tab] === true])),
    }] as const);
    return Object.fromEntries([...builtIns, ...custom]) as RoleAccess;
  }
  hasRole(role: unknown): role is Role {
    return isBuiltInRole(role) || (isCustomRole(role) && Object.hasOwn(this.roleAccess(), role));
  }
  private cleanRoleLabel(input: unknown, all: RoleAccess, except?: Role) {
    if (typeof input !== 'string' || !input.trim() || input.trim().length > 24 || /[\u0000-\u001f\u007f]/.test(input)) throw new Error('角色名称须为 1–24 个字符');
    const label = input.trim();
    if (Object.entries(all).some(([role, access]) => role !== except && access.label.toLowerCase() === label.toLowerCase())) throw new Error('角色名称已被使用');
    return label;
  }
  private mergeTabAccess(current: TabAccess, tabs: unknown) {
    if (!tabs || typeof tabs !== 'object' || Array.isArray(tabs)) throw new Error('标签权限格式错误');
    const next = { ...current };
    for (const [tab, allowed] of Object.entries(tabs)) {
      if (!appTabs.includes(tab as AppTab) || typeof allowed !== 'boolean') throw new Error('标签权限格式错误');
      next[tab as AppTab] = allowed;
    }
    return next;
  }
  private saveRoleAccess(all: RoleAccess) {
    this.db.prepare("INSERT INTO meta VALUES ('role-access', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(all));
  }
  addRole(label: unknown, tabs: unknown = {}) {
    const all = this.roleAccess();
    const role = `role_${randomBytes(12).toString('hex')}` as const;
    const closed = Object.fromEntries(appTabs.map(tab => [tab, false])) as TabAccess;
    all[role] = { label: this.cleanRoleLabel(label, all), tabs: this.mergeTabAccess(closed, tabs) };
    this.saveRoleAccess(all);
    return role;
  }
  setRoleAccess(role: Role, input: { label?: unknown; tabs?: unknown }) {
    const all = this.roleAccess();
    if (!Object.hasOwn(all, role)) throw new Error('角色不存在');
    const { label, tabs } = input;
    if (label !== undefined) all[role].label = this.cleanRoleLabel(label, all, role);
    if (tabs !== undefined) {
      if (role === 'super_admin') throw new Error('超级管理员始终可以访问全部标签');
      all[role].tabs = this.mergeTabAccess(all[role].tabs, tabs);
    }
    this.saveRoleAccess(all);
  }

  // Custom roles start with no operation permissions. Only built-in administrators can manage accounts.
  rolePermissions(access = this.roleAccess()): Record<Role, Permissions> {
    const saved = this.db.prepare("SELECT value FROM meta WHERE key='role-permissions'").get();
    const stored = saved ? JSON.parse(String(saved.value)) as Partial<Record<Role, Partial<Permissions>>> : {};
    const entries = (Object.keys(access) as Role[]).map(role => {
      if (role === 'super_admin') return [role, defaults.super_admin];
      const fallback = isBuiltInRole(role) ? defaults[role] : undefined;
      const permissions = Object.fromEntries(permissionKeys.map(key => {
        const fallbackKey = legacyLogisticsPermissions[key] ?? key;
        const allowed = key === 'accounts' && role !== 'admin' ? false
          : stored[role]?.[key] ?? stored[role]?.[fallbackKey] ?? fallback?.[fallbackKey] ?? false;
        return [key, allowed];
      }));
      return [role, permissions];
    });
    return Object.fromEntries(entries) as Record<Role, Permissions>;
  }
  setRolePermissions(role: Role, permissions: Partial<Permissions>) {
    if (role === 'super_admin') throw new Error('超级管理员始终拥有全部权限');
    const { super_admin: _super, ...all } = this.rolePermissions();
    if (!Object.hasOwn(all, role)) throw new Error('角色不存在');
    const previous = all[role];
    all[role] = Object.fromEntries(permissionKeys.map(key => {
      // A page still using the old permission list must not erase the logistics settings.
      const allowed = permissions[key] ?? (legacyLogisticsPermissions[key] ? previous[key] : false);
      return [key, Boolean(allowed) && (key !== 'accounts' || role === 'admin')];
    })) as Permissions;
    this.db.prepare("INSERT INTO meta VALUES ('role-permissions', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(all));
  }
  allowed(role: Role, permission: Permission | 'unknown') {
    if (role === 'super_admin') return true;
    return permission !== 'unknown' && Boolean(this.rolePermissions()[role]?.[permission]);
  }
  // Super admins manage everyone; admins with 'accounts' manage ordinary members only.
  canManage(actor: { username: string; role: Role }, username: string) {
    if (actor.role === 'super_admin') return true;
    const target = this.row(username);
    return actor.role === 'admin' && this.allowed('admin', 'accounts') && Boolean(target) && target!.role === 'member' && username !== actor.username;
  }
  canAssign(actor: { role: Role }, role: Role) { return actor.role === 'super_admin' || (actor.role === 'admin' && role === 'member' && this.allowed('admin', 'accounts')); }
}

async function hash(password: string, role: Role) {
  if (typeof password !== 'string' || password.length < 8) throw new Error('密码至少 8 位');
  if (passwordMinimum(role) === 12 && password.length < 12) throw new Error('管理员和超级管理员的密码至少 12 位');
  if (password.length > 200) throw new Error('密码最多 200 位');
  // At least two kinds of: upper-case letters, lower-case letters, digits, symbols.
  const kinds = [/[A-Z]/, /[a-z]/, /[0-9]/, /[^A-Za-z0-9]/].filter(kind => kind.test(password)).length;
  if (kinds < 2) throw new Error('密码需包含大写字母、小写字母、数字、符号中的至少两种');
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
