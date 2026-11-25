import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { Store } from '../server/store.ts';
import { Accounts, permissionFor, permissionKeys, tabsForPath } from '../server/auth.ts';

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
    assert.equal(permissionFor('GET', '/API/SALES/LINGXING/', {}), 'unknown');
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

test('logistics-only grants keep product and sales operations read-only and preserve legacy access', () => {
  const store = new Store(':memory:');
  const accounts = new Accounts(store.db);
  try {
    const role = accounts.addRole('物控', { overview: true, sales: true, logistics: true });
    const legacyRole = accounts.addRole('旧物流组', { logistics: true });
    store.db.prepare("INSERT INTO meta VALUES('role-permissions',?)").run(JSON.stringify({
      admin: { edit: false, collect: false },
      [legacyRole]: { edit: true, collect: true, export: false },
    }));
    assert.equal(accounts.allowed('admin', 'logisticsEdit'), false);
    assert.equal(accounts.allowed('admin', 'logisticsSync'), false);
    assert.equal(accounts.allowed('member', 'logisticsExport'), true);
    assert.equal(accounts.allowed(legacyRole, 'logisticsEdit'), true);
    assert.equal(accounts.allowed(legacyRole, 'logisticsSync'), true);
    assert.equal(accounts.allowed(legacyRole, 'logisticsExport'), false);

    accounts.setRolePermissions(role, { logisticsEdit: true, logisticsExport: true, logisticsSync: true });
    accounts.setRolePermissions(role, {}); // Older clients send none of the new permission keys.
    const grants = accounts.rolePermissions()[role];
    assert.equal(grants.logisticsEdit, true);
    assert.equal(grants.logisticsExport, true);
    assert.equal(grants.logisticsSync, true);
    assert.equal(grants.edit, false);
    assert.equal(grants.collect, false);
    assert.equal(grants.export, false);
    assert.equal(accounts.allowed(legacyRole, 'logisticsEdit'), true);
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

test('AliExpress actions use the same permissions as Amazon ones; its settings are for the super admin', () => {
  assert.equal(permissionFor('GET', '/api/aliexpress', {}), null);
  assert.equal(permissionFor('POST', '/api/aliexpress/products', {}), 'add');
  assert.equal(permissionFor('PATCH', '/api/aliexpress/products/3', {}), 'edit');
  assert.equal(permissionFor('DELETE', '/api/aliexpress/products/3', {}), 'remove');
  assert.equal(permissionFor('POST', '/api/aliexpress/runs', {}), 'collect');
  assert.equal(permissionFor('POST', '/api/aliexpress/runs/resume', {}), 'collect');
  assert.equal(permissionFor('POST', '/api/aliexpress/verify', {}), 'collect');
  assert.equal(permissionFor('PUT', '/api/aliexpress/settings', {}), 'unknown');
});


test('role display names and tab access persist independently of operation permissions', () => {
  const store = new Store(':memory:'); const accounts = new Accounts(store.db);
  try {
    assert.ok(Object.values(accounts.roleAccess().member.tabs).every(Boolean));
    const memberPermissions = accounts.rolePermissions().member;
    accounts.setRoleAccess('member', { label: '  物流同事  ', tabs: { overview: false, sales: false } });
    accounts.setRoleAccess('member', { tabs: { offsite: false } });
    const role = new Accounts(store.db).roleAccess().member;
    assert.deepEqual(role, { label: '物流同事', tabs: { overview: false, reviews: true, sales: false, offsite: false, logistics: true } });
    assert.deepEqual(accounts.rolePermissions().member, memberPermissions);
    assert.throws(() => accounts.setRoleAccess('admin', { label: '物流同事' }), /已被使用/);
    assert.throws(() => accounts.setRoleAccess('member', { label: '其他', tabs: { sales: 'yes' } }), /格式错误/);
    assert.throws(() => accounts.setRoleAccess('super_admin', { tabs: { overview: false } }), /超级管理员/);
    assert.deepEqual(accounts.roleAccess().member, role);
    assert.ok(Object.values(accounts.roleAccess().super_admin.tabs).every(Boolean));
  } finally { store.close(); }
});

test('a custom role has independent grants and remains assignable after a restart', async () => {
  const store = new Store(':memory:'); const accounts = new Accounts(store.db);
  try {
    const emptyRole = accounts.addRole('仓库助理');
    assert.ok(Object.values(accounts.roleAccess()[emptyRole].tabs).every(value => !value));
    const role = accounts.addRole('  物流专员  ', { logistics: true });
    assert.ok(Object.values(accounts.rolePermissions()[role]).every(value => !value));
    assert.throws(() => accounts.addRole('物流专员'), /已被使用/);
    assert.throws(() => accounts.addRole('错误标签', { invalid: true }), /格式错误/);
    assert.equal(accounts.canAssign({ role: 'super_admin' }, role), true);
    assert.equal(accounts.canAssign({ role: 'admin' }, role), false);
    await accounts.add('qa-logistics', 'test1234', role);
    await accounts.add('qa-member', 'test1234', 'member');
    const login = await accounts.login('qa-logistics', 'test1234');
    assert.equal(login?.role, role);
    const token = accounts.createSession('qa-logistics');
    accounts.setRolePermissions(role, { edit: true, accounts: true });
    accounts.setRoleAccess(role, { label: '物流组' });
    const reopened = new Accounts(store.db);
    assert.equal(Object.hasOwn(reopened.roleAccess(), role), true);
    assert.deepEqual(reopened.roleAccess()[role], { label: '物流组', tabs: { overview: false, reviews: false, sales: false, offsite: false, logistics: true } });
    assert.equal(reopened.allowed(role, 'edit'), true);
    assert.equal(reopened.allowed(role, 'accounts'), false);
    assert.equal(reopened.allowed(role, 'unknown'), false);
    assert.equal(reopened.session(token)?.role, role);
    assert.equal(reopened.canManage({ username: 'qa-admin', role: 'admin' }, 'qa-logistics'), false);
    reopened.setRole('qa-member', role);
    assert.equal((await reopened.login('qa-member', 'test1234'))?.role, role);
    assert.equal(reopened.rolePermissions().member.export, true);
    assert.throws(() => reopened.setRole('qa-member', 'role_invalid'), /角色不存在/);
  } finally { store.close(); }
});

test('module routes and images belong to the appropriate tabs', () => {
  for (const [path, tab] of [
    ['/api/dashboard', 'overview'], ['/API/EXPORT/', 'overview'], ['/api/aliexpress/shots/1', 'overview'],
    ['/api/reviews/image', 'reviews'], ['/api/sales/rules', 'sales'], ['/api/offsite/brief/read', 'offsite'],
    ['/api/logistics/book', 'logistics'],
  ]) assert.deepEqual(tabsForPath(path), [tab]);
  assert.deepEqual(tabsForPath('/thumb/product-images/x.jpg'), ['overview', 'sales']);
  assert.deepEqual(tabsForPath('/thumb/review-product-images/x.jpg'), ['reviews', 'sales']);
  assert.deepEqual(tabsForPath('/api/account'), []);
});
