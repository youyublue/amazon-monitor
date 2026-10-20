import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../server/store.ts';
import { Accounts, LoginLimiter, canWrite } from '../server/auth.ts';

test('accounts store a salted password hash and log in only with the right password', async () => {
  const store = new Store(':memory:'); const accounts = new Accounts(store.db);
  try {
    await accounts.add('boss', 'correct horse 42', 'admin');
    await accounts.add('team', 'viewer-pass-123', 'viewer');
    const row = store.db.prepare("SELECT passwordHash FROM accounts WHERE username='boss'").get();
    assert.ok(!String(row?.passwordHash).includes('correct horse'));
    assert.equal((await accounts.login('boss', 'correct horse 42'))?.role, 'admin');
    assert.equal(await accounts.login('boss', 'wrong password!!'), null);
    assert.equal(await accounts.login('nobody', 'correct horse 42'), null);
    await assert.rejects(() => accounts.add('short', 'Ab1', 'viewer'), /至少 8 位/);
    await assert.rejects(() => accounts.add('plain', 'abcdefgh', 'viewer'), /至少两种/);
    await assert.rejects(() => accounts.add('digits', '12345678', 'viewer'), /至少两种/);
    await accounts.add('mixed', 'abcd1234', 'viewer');
    await accounts.add('cases', 'abcdEFGH', 'viewer');
    await accounts.add('symbol', 'abcdefg!', 'viewer');
    await assert.rejects(() => accounts.add('Bad Name!', 'long enough pw', 'viewer'), /用户名/);
    await assert.rejects(() => accounts.add('boss', 'another password', 'admin'), /已存在/);
    assert.deepEqual(accounts.list().map(a => `${a.username}:${a.role}`), ['boss:admin', 'cases:viewer', 'mixed:viewer', 'symbol:viewer', 'team:viewer']);
  } finally { store.close(); }
});

test('sessions last seven days, survive a restart, and end at logout or when the account is removed', async () => {
  const store = new Store(':memory:'); const accounts = new Accounts(store.db);
  try {
    await accounts.add('team', 'viewer-pass-123', 'viewer');
    const now = Date.parse('2026-10-20T00:00:00Z');
    const token = accounts.createSession('team', now);
    assert.equal(accounts.session(token, now + 3600000)?.role, 'viewer');
    assert.equal(new Accounts(store.db).session(token, now + 3600000)?.username, 'team');
    assert.equal(accounts.session(token, now + 8 * 86400000), null);
    const other = accounts.createSession('team', now);
    accounts.endSession(other); assert.equal(accounts.session(other, now), null);
    const third = accounts.createSession('team', now);
    accounts.remove('team'); assert.equal(accounts.session(third, now), null);
    assert.equal(accounts.session('forged-token', now), null);
  } finally { store.close(); }
});

test('five failed logins lock that address and that username for fifteen minutes', () => {
  const limiter = new LoginLimiter(); const now = Date.parse('2026-10-20T00:00:00Z');
  for (let i = 0; i < 5; i++) { assert.equal(limiter.blocked('1.2.3.4', 'boss', now), false); limiter.fail('1.2.3.4', 'boss', now); }
  assert.equal(limiter.blocked('1.2.3.4', 'someone', now), true);
  assert.equal(limiter.blocked('5.6.7.8', 'boss', now), true);
  assert.equal(limiter.blocked('5.6.7.8', 'someone', now), false);
  assert.equal(limiter.blocked('1.2.3.4', 'boss', now + 15 * 60000 + 1), false);
});

test('a read-only account can look and export but not change anything', () => {
  assert.equal(canWrite('viewer', 'GET', '/api/dashboard'), true);
  assert.equal(canWrite('viewer', 'GET', '/api/export'), true);
  assert.equal(canWrite('viewer', 'POST', '/api/logout'), true);
  for (const [method, url] of [['POST', '/api/runs'], ['POST', '/api/products'], ['PATCH', '/api/products/B0B5STCX1L'], ['PUT', '/api/settings'], ['POST', '/api/review-events/read'], ['DELETE', '/api/products/x']]) assert.equal(canWrite('viewer', method, url), false);
  assert.equal(canWrite('admin', 'POST', '/api/runs'), true);
});
