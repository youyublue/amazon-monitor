import type { Express, Request, Response } from 'express';
import { Accounts, permissionKeys, permissionLabels, type Account, type Permissions, type Role } from './auth.ts';

type Actor = Account & { local?: boolean };
const actorOf = (res: Response) => res.locals.account as Actor;
const deny = (res: Response, message: string) => { res.status(403).json({ error: message }); };

// Account management: super admins manage every account and the role permissions; admins with the
// "accounts" permission manage ordinary members only. Everyone can change their own password.
export function accountsApi(app: Express, accounts: Accounts, cookieFor: (req: Request, token: string) => string) {
  const roleOf = (value: unknown): Role => {
    if (!accounts.hasRole(value)) throw new Error('角色不存在');
    return value;
  };
  const roleSettings = () => {
    const roleAccess = accounts.roleAccess();
    return { roleAccess, rolePermissions: accounts.rolePermissions(roleAccess) };
  };
  const mayManageAny = (actor: Actor) => actor.role === 'super_admin' || (actor.role === 'admin' && accounts.allowed('admin', 'accounts'));

  app.get('/api/accounts', (_req, res) => {
    const actor = actorOf(res);
    if (!mayManageAny(actor)) { deny(res, '没有管理账号的权限'); return; }
    const all = accounts.list();
    const settings = roleSettings();
    res.json({
      me: { username: actor.username, role: actor.role, local: Boolean(actor.local) },
      accounts: actor.role === 'super_admin' ? all : all.filter(a => a.role === 'member'),
      ...settings, permissionKeys, permissionLabels,
      assignable: (Object.keys(settings.roleAccess) as Role[]).filter(role => accounts.canAssign(actor, role)),
      loginLog: actor.role === 'super_admin' ? accounts.loginLog(100) : [],
      recentFailures: actor.role === 'super_admin' ? accounts.recentFailures(60) : 0,
    });
  });
  app.post('/api/accounts', async (req, res) => {
    const actor = actorOf(res); const role = roleOf(req.body?.role);
    if (!accounts.canAssign(actor, role)) { deny(res, `不能创建${accounts.roleAccess()[role].label}账号`); return; }
    const username = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
    await accounts.add(username, typeof req.body?.password === 'string' ? req.body.password : '', role);
    res.json({ ok: true, username });
  });
  app.patch('/api/accounts/:username', (req, res) => {
    const actor = actorOf(res); const username = String(req.params.username);
    if (!accounts.canManage(actor, username)) { deny(res, '不能管理这个账号'); return; }
    if (req.body?.role !== undefined) {
      const role = roleOf(req.body.role);
      if (!accounts.canAssign(actor, role)) { deny(res, `不能设为${accounts.roleAccess()[role].label}`); return; }
      accounts.setRole(username, role);
    }
    if (req.body?.disabled !== undefined) {
      if (username === actor.username) { deny(res, '不能停用自己的账号'); return; }
      accounts.setDisabled(username, Boolean(req.body.disabled));
    }
    res.json({ ok: true });
  });
  // Reset someone's password (the manager types the new one and passes it on).
  app.post('/api/accounts/:username/password', async (req, res) => {
    const actor = actorOf(res); const username = String(req.params.username);
    if (!accounts.canManage(actor, username)) { deny(res, '不能管理这个账号'); return; }
    await accounts.setPassword(username, typeof req.body?.password === 'string' ? req.body.password : '');
    res.json({ ok: true });
  });
  app.delete('/api/accounts/:username', (req, res) => {
    const actor = actorOf(res); const username = String(req.params.username);
    if (username === actor.username) { deny(res, '不能删除自己的账号'); return; }
    if (!accounts.canManage(actor, username)) { deny(res, '不能管理这个账号'); return; }
    res.json({ ok: accounts.remove(username) });
  });
  app.post('/api/roles', (req, res) => {
    if (actorOf(res).role !== 'super_admin') { deny(res, '只有超级管理员可以新增角色'); return; }
    const role = accounts.addRole(req.body?.label, req.body?.tabs);
    res.status(201).json({ role, ...roleSettings() });
  });
  app.put('/api/roles/:role', (req, res) => {
    if (actorOf(res).role !== 'super_admin') { deny(res, '只有超级管理员可以修改角色权限'); return; }
    const role = roleOf(req.params.role);
    const { permissions, label, tabs } = req.body || {};
    if (permissions !== undefined && label === undefined && tabs === undefined) {
      if (!permissions || typeof permissions !== 'object' || Array.isArray(permissions)) throw new Error('权限格式错误');
      accounts.setRolePermissions(role, permissions as Partial<Permissions>);
    } else {
      if (permissions !== undefined || (label === undefined && tabs === undefined)) throw new Error('角色设置格式错误');
      accounts.setRoleAccess(role, { label, tabs });
    }
    res.json({ ok: true, ...roleSettings() });
  });
  // Change one's own password; other sessions end, this one is renewed.
  app.post('/api/account/password', async (req, res) => {
    const actor = actorOf(res);
    if (actor.local) throw new Error('本机访问不使用账号密码；请用账号登录后修改，或在“账号管理”里重置');
    if (!await accounts.checkPassword(actor.username, typeof req.body?.current === 'string' ? req.body.current : '')) { res.status(400).json({ error: '当前密码不正确' }); return; }
    await accounts.setPassword(actor.username, typeof req.body?.password === 'string' ? req.body.password : '');
    res.setHeader('Set-Cookie', cookieFor(req, accounts.createSession(actor.username)));
    res.json({ ok: true });
  });
}
