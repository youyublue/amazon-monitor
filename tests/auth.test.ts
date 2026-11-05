import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { Store } from '../server/store.ts';
import { Accounts, permissionFor, permissionKeys } from '../server/auth.ts';

test('accounts store a salted password hash and log in only with the right password', async () => {
  const store = new Store(':memory:'); const accounts = new Accounts(store.db);
  try {
    await accounts.add('boss', 'Correct-horse-42', 'super_admin');
    await accounts.add('team', 'viewer123', 'member');
    const row = store.db.prepare("SELECT passwordHash FROM accounts WHERE username='boss'").get();
    assert.ok(!String(row?.passwordHash).includes('Correct-horse'));
    assert.equal((await accounts.login('boss', 'Correct-horse-42'))?.role, 'super_admin');
    assert.equal(await accounts.login('boss', 'wrong password!!'), null);
    assert.equal(await accounts.login('nobody', 'Correct-horse-42'), null);
    await assert.rejects(() => accounts.add('Bad Name!', 'long enough pw1', 'member'), /用户名/);
    await assert.rejects(() => accounts.add('boss', 'another password1', 'admin'), /已存在/);
    assert.deepEqual(accounts.list().map(a => `${a.username}:${a.role}`), ['boss:super_admin', 'team:member']);
  } finally { store.close(); }
});

test('passwords: members need 8+ characters of two kinds, admins and super admins 12+', async () => {
  const store = new Store(':memory:'); const accounts = new Accounts(store.db);
  try {
    await assert.rejects(() => accounts.add('a1', 'Ab1', 'member'), /至少 8 位/);
    await assert.rejects(() => accounts.add('a2', 'abcdefgh', 'member'), /至少两种/);
    await accounts.add('a3', 'abcd1234', 'member');
    await assert.rejects(() => accounts.add('a4', 'abcd1234', 'admin'), /至少 12 位/);
    await accounts.add('a5', 'abcd1234efgh', 'admin');
  } finally { store.close(); }
});

test('older admin / viewer accounts become super admin / member once', () => {
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL); CREATE TABLE accounts (username TEXT PRIMARY KEY, role TEXT NOT NULL, passwordHash TEXT NOT NULL, createdAt TEXT NOT NULL); INSERT INTO accounts VALUES ('old-admin','admin','x','2026'),('old-viewer','viewer','x','2026')");
  const accounts = new Accounts(db);
  assert.deepEqual(accounts.list().map(a => `${a.username}:${a.role}`), ['old-admin:super_admin', 'old-viewer:member']);
  new Accounts(db);   // second start: no change
  assert.deepEqual(accounts.list().map(a => a.role), ['super_admin', 'member']);
});

test('sessions last seven days, and end at logout, password reset, disabling or deletion', async () => {
  const store = new Store(':memory:'); const accounts = new Accounts(store.db);
  try {
    await accounts.add('team', 'viewer123', 'member');
    const now = Date.parse('2026-10-20T00:00:00Z');
    const token = accounts.createSession('team', now);
    assert.equal(accounts.session(token, now + 3600000)?.role, 'member');
    assert.equal(accounts.session(token, now + 8 * 86400000), null);
    const t2 = accounts.createSession('team', now); accounts.endSession(t2); assert.equal(accounts.session(t2, now), null);
    const t3 = accounts.createSession('team', now); await accounts.setPassword('team', 'newpass456'); assert.equal(accounts.session(t3, now), null);
    assert.ok(await accounts.login('team', 'newpass456'));
    const t4 = accounts.createSession('team', now); accounts.setDisabled('team', true);
    assert.equal(accounts.session(t4, now), null); assert.equal(await accounts.login('team', 'newpass456'), null);
    accounts.setDisabled('team', false); assert.ok(await accounts.login('team', 'newpass456'));
    const t5 = accounts.createSession('team', now); accounts.remove('team'); assert.equal(accounts.session(t5, now), null);
    assert.equal(accounts.session('forged-token', now), null);
  } finally { store.close(); }
});

test('five failed logins in 15 minutes lock that address and that username; the record survives a restart', () => {
  const store = new Store(':memory:'); const accounts = new Accounts(store.db); const now = Date.parse('2026-10-20T00:00:00Z');
  try {
    for (let i = 0; i < 5; i++) { assert.equal(accounts.blocked('1.2.3.4', 'boss', now), false); accounts.logLogin('boss', '1.2.3.4', false, now); }
    const restarted = new Accounts(store.db);
    assert.equal(restarted.blocked('1.2.3.4', 'someone', now), true);
    assert.equal(restarted.blocked('5.6.7.8', 'boss', now), true);
    assert.equal(restarted.blocked('5.6.7.8', 'someone', now), false);
    assert.equal(restarted.blocked('1.2.3.4', 'boss', now + 15 * 60000 + 1), false);
    assert.deepEqual(restarted.loginLog(2).map(l => [l.username, l.success]), [['boss', false], ['boss', false]]);
  } finally { store.close(); }
});

test('each request needs one permission; super admins have all, the others what is switched on', async () => {
  const store = new Store(':memory:'); const accounts = new Accounts(store.db);
  try {
    assert.equal(permissionFor('GET', '/api/dashboard', {}), null);
    assert.equal(permissionFor('GET', '/api/export', {}), 'export');
    assert.equal(permissionFor('POST', '/api/products', {}), 'add');
    assert.equal(permissionFor('POST', '/api/reviews/targets/import-own', {}), 'add');
    assert.equal(permissionFor('PATCH', '/api/products/B0F4DKGRDN', { brand: 'ILIFE' }), 'edit');
    assert.equal(permissionFor('PATCH', '/api/products/B0F4DKGRDN', { removed: true }), 'remove');
    assert.equal(permissionFor('POST', '/api/runs', {}), 'collect');
    assert.equal(permissionFor('POST', '/api/reviews/browser/open', {}), 'collect');
    assert.equal(permissionFor('PUT', '/api/settings', {}), 'unknown');   // collection settings: super admin only
    assert.equal(permissionFor('POST', '/api/review-events/read', {}), 'notifications');
    assert.equal(permissionFor('POST', '/api/account/password', {}), null);
    assert.equal(permissionFor('POST', '/api/accounts', {}), 'accounts');
    assert.equal(permissionFor('GET', '/api/sales', {}), null);
    assert.equal(permissionFor('POST', '/api/sales/refresh', {}), 'collect');
    assert.equal(permissionFor('PUT', '/api/sales/rules', {}), 'unknown');
    assert.equal(permissionFor('PUT', '/api/sales/lingxing', {}), 'unknown');
    assert.equal(permissionFor('GET', '/api/sales/lingxing', {}), 'unknown');   // LingXing config is never shown to others
    assert.ok(!(permissionKeys as readonly string[]).includes('settings'));
    assert.equal(permissionFor('DELETE', '/api/something-new', {}), 'unknown');   // unknown writes: super admin only
    const roles = accounts.rolePermissions();
    assert.deepEqual(Object.keys(roles.super_admin).sort(), [...permissionKeys].sort());
    assert.equal(accounts.allowed('super_admin', 'unknown'), true);
    assert.equal(accounts.allowed('member', 'export'), true);
    assert.equal(accounts.allowed('member', 'collect'), false);
    assert.equal(accounts.allowed('admin', 'collect'), true);
    accounts.setRolePermissions('member', { ...roles.member, collect: true });
    assert.equal(accounts.allowed('member', 'collect'), true);
    assert.equal(accounts.allowed('member', 'unknown'), false);
    assert.throws(() => accounts.setRolePermissions('super_admin', { ...roles.super_admin, collect: false }), /超级管理员/);
    store.db.prepare("UPDATE meta SET value=? WHERE key='role-permissions'").run(JSON.stringify({ admin: { ...accounts.rolePermissions().admin, settings: true }, member: accounts.rolePermissions().member }));
    assert.ok(!('settings' in accounts.rolePermissions().admin));
  } finally { store.close(); }
});

test('admins with account rights manage members only; the last super admin cannot be removed or demoted', async () => {
  const store = new Store(':memory:'); const accounts = new Accounts(store.db);
  try {
    await accounts.add('boss', 'Correct-horse-42', 'super_admin');
    await accounts.add('lead', 'Admin-pass-123', 'admin');
    await accounts.add('team', 'viewer123', 'member');
    const lead = { username: 'lead', role: 'admin' as const };
    assert.equal(accounts.canManage(lead, 'team'), true);
    assert.equal(accounts.canManage(lead, 'boss'), false);
    assert.equal(accounts.canManage(lead, 'lead'), false);
    assert.equal(accounts.canAssign(lead, 'admin'), false);
    assert.equal(accounts.canAssign({ role: 'super_admin' }, 'admin'), true);
    assert.throws(() => accounts.remove('boss'), /最后一个超级管理员/);
    assert.throws(() => accounts.setRole('boss', 'admin'), /最后一个超级管理员/);
    assert.throws(() => accounts.setDisabled('boss', true), /最后一个超级管理员/);
  } finally { store.close(); }
});

test('sign-in attempts sent at the same moment still stop after five failures', async () => {
  const store = new Store(':memory:'); const accounts = new Accounts(store.db);
  try {
    await accounts.add('team', 'viewer123', 'member');
    const guesses = [...Array.from({ length: 19 }, (_, i) => `wrong-guess-${i}`), 'viewer123'];
    const results = await Promise.all(guesses.map(password => accounts.attempt('team', password, '1.2.3.4')));
    assert.equal(results.filter(r => !r.blocked).length, 5);
    assert.equal(results.filter(r => r.account).length, 0);
    assert.equal((await accounts.attempt('team', 'viewer123', '5.6.7.8')).blocked, true);
    assert.equal(accounts.loginLog(10).filter(l => !l.success).length, 5);
  } finally { store.close(); }
});

test('a successful sign-in is logged as one success, not as a failure', async () => {
  const store = new Store(':memory:'); const accounts = new Accounts(store.db);
  try {
    await accounts.add('team', 'viewer123', 'member');
    assert.equal((await accounts.attempt('team', 'viewer123', '1.2.3.4')).account?.username, 'team');
    assert.equal((await accounts.attempt('', 'whatever1', '1.2.3.4')).account, null);
    assert.deepEqual(accounts.loginLog(10).map(l => [l.username, l.success]), [['(空)', false], ['team', true]]);
    assert.equal(accounts.recentFailures(60), 1);
  } finally { store.close(); }
});

test('letter case and a trailing slash, which Express routing ignores, do not change the permission needed', () => {
  for (const path of ['/api/export/', '/API/EXPORT', '/Api/Export/']) assert.equal(permissionFor('GET', path, {}), 'export');
  for (const path of ['/api/sales/lingxing/', '/API/Sales/LingXing']) assert.equal(permissionFor('GET', path, {}), 'unknown');
  assert.equal(permissionFor('PUT', '/API/SETTINGS/', {}), 'unknown');
  assert.equal(permissionFor('POST', '/API/Products/', {}), 'add');
  assert.equal(permissionFor('PATCH', '/api/products/B0ABCDEFGH/', { removed: true }), 'remove');
  assert.equal(permissionFor('PATCH', '/API/PRODUCTS/B0ABCDEFGH', {}), 'edit');
  assert.equal(permissionFor('DELETE', '/api/reviews/targets/B0ABCDEFGH/', {}), 'remove');
  assert.equal(permissionFor('POST', '/API/RUNS/', {}), 'collect');
  assert.equal(permissionFor('GET', '/', {}), null);
});
