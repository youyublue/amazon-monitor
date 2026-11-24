import React, { useEffect, useId, useRef, useState } from 'react';
import { appTabs, isBuiltInRole, passwordMinimum, permissionKeys, permissionLabels, roleLabels, tabLabels, type AppTab, type Permission, type Permissions, type Role, type TabAccess } from '../shared/roles';

type RoleSettings = Pick<AccountsData, 'roleAccess' | 'rolePermissions'>;

interface AccountRow { username: string; role: Role; createdAt: string; disabled?: boolean; lastLoginAt?: string | null }
interface LoginRecord { at: string; username: string; ip: string; success: boolean }
interface AccountsData {
  me: { username: string; role: Role; local: boolean }; accounts: AccountRow[]; rolePermissions: Record<Role, Permissions>;
  roleAccess: Record<Role, { label: string; tabs: TabAccess }>;
  assignable: Role[]; loginLog: LoginRecord[]; recentFailures: number;
}
const stamp = (s: string | null | undefined) => s ? new Date(s).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : '—';
async function request<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(url, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  const result = await response.json().catch(() => ({}));
  if (response.status === 401 && result.login) { location.href = '/login'; throw new Error(result.error); }
  if (!response.ok) throw new Error(result.error || '请求失败'); return result;
}
const passwordRule = (role: Role) => `至少 ${passwordMinimum(role)} 位，含大写、小写、数字、符号中的至少两种`;

function Dialog({ title, close, children }: { title: string; close: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className="modal" onClose={close} onCancel={close}><div className="modal-head"><h2>{title}</h2><button className="icon-button" onClick={close} aria-label="关闭">×</button></div>{children}</dialog>;
}

function NewPasswordField({ label, value, onChange, allowReveal, children }: {
  label: string; value: string; onChange: (value: string) => void; allowReveal: boolean; children?: React.ReactNode;
}) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  const toggleLabel = visible ? '隐藏' : '显示';
  return <div className="account-field">
    <label htmlFor={id}>{label}</label>
    <div className="account-password-input">
      <input id={id} type={visible ? 'text' : 'password'} autoComplete="new-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} required value={value} onChange={e => onChange(e.target.value)}/>
      {allowReveal && <button type="button" className="button" aria-label={`${toggleLabel}${label}`} aria-controls={id} onClick={() => setVisible(show => !show)}>{toggleLabel}</button>}
    </div>
    {children}
  </div>;
}

// Two password fields that must match; used for new accounts, resets and one's own change.
function NewPassword({ role, onSubmit, busy, submitLabel, extra, allowReveal = false }: { role: Role; onSubmit: (password: string) => void; busy: boolean; submitLabel: string; extra?: React.ReactNode; allowReveal?: boolean }) {
  const [first, setFirst] = useState(''); const [second, setSecond] = useState('');
  const mismatch = second.length > 0 && first !== second;
  const ready = !busy && first.length > 0 && first === second;
  return <form className="account-form" onSubmit={e => { e.preventDefault(); if (ready) onSubmit(first); }}>
    {extra}
    <NewPasswordField label="新密码" value={first} onChange={setFirst} allowReveal={allowReveal}><small>{passwordRule(role)}</small></NewPasswordField>
    <NewPasswordField label="确认密码" value={second} onChange={setSecond} allowReveal={allowReveal}>{mismatch && <small className="error">两次输入不一致</small>}</NewPasswordField>
    <button className="button primary" type="submit" disabled={!ready}>{submitLabel}</button>
  </form>;
}

export function PasswordDialog({ role, close }: { role: Role; close: () => void }) {
  const [current, setCurrent] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [done, setDone] = useState(false);
  return <Dialog title="修改我的密码" close={close}>
    {done ? <><p>密码已修改。其他设备上的登录已失效，需要用新密码重新登录。</p><div className="modal-actions"><span/><button className="button primary" onClick={close}>好的</button></div></> :
      <NewPassword role={role} busy={busy} submitLabel="修改密码" extra={<label>当前密码<input type="password" autoComplete="current-password" required value={current} onChange={e => setCurrent(e.target.value)}/></label>}
        onSubmit={async password => { setBusy(true); setError(''); try { await request('/api/account/password', 'POST', { current, password }); setDone(true); } catch (e) { setError((e as Error).message); } finally { setBusy(false); } }}/>}
    {error && <p className="error">{error}</p>}
  </Dialog>;
}

function RoleNameEditor({ role, name, busy, save }: { role: Role; name: string; busy: boolean; save: (value: string) => void }) {
  const [value, setValue] = useState(name);
  const nextName = value.trim();
  return <form className="role-name-form" onSubmit={e => { e.preventDefault(); if (!busy && nextName && nextName !== name) save(nextName); }}>
    <label className="account-field">{isBuiltInRole(role) ? roleLabels[role] : name}<input value={value} maxLength={24} required onChange={e => setValue(e.target.value)}/></label>
    <button type="submit" className="button" disabled={busy || !nextName || nextName === name}>保存名称</button>
  </form>;
}

function CreateRoleDialog({ close, onCreated }: { close: () => void; onCreated: (settings: RoleSettings & { role: Role }) => void }) {
  const [label, setLabel] = useState('');
  const [tabs, setTabs] = useState<Partial<TabAccess>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return <Dialog title="新增角色" close={close}>
    <form onSubmit={async e => {
      e.preventDefault();
      if (busy || !label.trim()) return;
      setBusy(true);
      setError('');
      try {
        const result = await request<RoleSettings & { role: Role }>('/api/roles', 'POST', { label, tabs });
        onCreated(result);
      } catch (e) { setError((e as Error).message); }
      finally { setBusy(false); }
    }}>
      <label className="field-label">角色名称<input required autoFocus maxLength={24} value={label} onChange={e => setLabel(e.target.value)}/></label>
      <fieldset className="role-create-tabs"><legend>允许访问的标签</legend>
        {appTabs.map(tab => <label className="check-label" key={tab}><input type="checkbox" checked={tabs[tab] === true} onChange={e => setTabs({ ...tabs, [tab]: e.target.checked })}/>{tabLabels[tab]}</label>)}
      </fieldset>
      <p className="muted small">创建后可在「操作权限」中开启所需操作。</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="modal-actions"><button type="button" className="button" onClick={close}>取消</button><button type="submit" className="button primary" disabled={busy || !label.trim()}>创建角色</button></div>
    </form>
  </Dialog>;
}

export function AccountsPanel({ onAccessChange }: { onAccessChange: () => void }) {
  const [data, setData] = useState<AccountsData | null>(null); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false); const [revision, setRevision] = useState(0);
  const [creating, setCreating] = useState(false); const [newName, setNewName] = useState(''); const [newRole, setNewRole] = useState<Role>('member');
  const [creatingRole, setCreatingRole] = useState(false);
  const [resetting, setResetting] = useState<AccountRow | null>(null);
  useEffect(() => {
    let disposed = false;
    request<AccountsData>('/api/accounts').then(result => {
      if (disposed) return;
      setData(result);
      setNewRole(current => result.assignable.includes(current) ? current : (result.assignable[0] ?? 'member'));
    }).catch(e => { if (!disposed) setError(e.message); });
    return () => { disposed = true; };
  }, [revision]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 3000);
    return () => clearTimeout(timer);
  }, [notice]);
  async function act(fn: () => Promise<unknown>, message: string) {
    setBusy(true); setError(''); setNotice('');
    try { await fn(); setNotice(message); setRevision(v => v + 1); return true; } catch (e) { setError((e as Error).message); return false; } finally { setBusy(false); }
  }
  const superAdmin = data?.me.role === 'super_admin';
  const roles = Object.keys(data?.roleAccess ?? {}) as Role[];
  const roleName = (role: Role) => data?.roleAccess[role]?.label ?? (isBuiltInRole(role) ? roleLabels[role] : role);
  const saveRole = (role: Role, body: { label: string } | { tabs: Partial<TabAccess> } | { permissions: Permissions }, message: string) => act(async () => {
    const result = await request<RoleSettings>(`/api/roles/${role}`, 'PUT', body);
    setData(current => current && { ...current, ...result });
    onAccessChange();
  }, message);
  const togglePermission = (role: Role, key: Permission, on: boolean) => saveRole(role, { permissions: { ...data!.rolePermissions[role], [key]: on } }, `${roleName(role)}${on ? '已开启' : '已关闭'}「${permissionLabels[key]}」`);
  const toggleTab = (role: Role, key: AppTab, on: boolean) => saveRole(role, { tabs: { [key]: on } }, `${roleName(role)}${on ? '已开放' : '已关闭'}「${tabLabels[key]}」`);

  return <div className="content accounts-content">
    <div className="page-heading"><div><h1>账号管理</h1></div><div className="heading-actions"><button className="button primary" onClick={() => setCreating(v => !v)}>新建账号</button></div></div>
    {error && <div className="alert" role="alert">{error}<button onClick={() => setError('')}>×</button></div>}
    {notice && <div className="toast" role="status">{notice}</div>}
    {superAdmin && (data?.recentFailures ?? 0) >= 10 && <div className="alert warning-text" role="status">过去 1 小时有 {data!.recentFailures} 次登录失败，请查看下方登录记录确认来源。</div>}
    {!data && !error && <div className="loading-bar" role="progressbar" aria-label="正在读取账号"><i/></div>}

    {creating && data && <section className="account-card account-create"><h2>新建账号</h2>
      <NewPassword role={newRole} busy={busy} submitLabel="创建账号" allowReveal extra={<>
        <label>用户名<input required autoCapitalize="none" pattern="[a-z0-9][a-z0-9_.\-]{1,31}" title="2–32 位小写字母、数字、点、横线或下划线" value={newName} onChange={e => setNewName(e.target.value.toLowerCase())}/><small>2–32 位小写字母、数字、点、横线或下划线</small></label>
        <label>角色<select value={newRole} onChange={e => setNewRole(e.target.value as Role)}>{data.assignable.map(r => <option key={r} value={r}>{roleName(r)}</option>)}</select></label>
      </>} onSubmit={password => act(() => request('/api/accounts', 'POST', { username: newName, role: newRole, password }), `已创建 ${newName}（${roleName(newRole)}）`).then(ok => { if (ok) { setCreating(false); setNewName(''); } })}/>
    </section>}

    {data && <section className="account-card"><div className="row-between"><h2>账号</h2><span className="muted small">{data.accounts.length} 个</span></div>
      <div className="account-table-wrap"><table className="account-table"><thead><tr><th>用户名</th><th>角色</th><th>状态</th><th>上次登录</th><th>创建时间</th><th>操作</th></tr></thead><tbody>
        {data.accounts.map(a => { const self = a.username === data.me.username; return <tr key={a.username} className={a.disabled ? 'disabled' : ''}>
          <td><strong>{a.username}</strong>{self && <span className="tag">我</span>}</td>
          <td>{self || !data.assignable.includes(a.role) ? roleName(a.role) : <select aria-label={`${a.username} 的角色`} value={a.role} disabled={busy} onChange={e => act(() => request(`/api/accounts/${a.username}`, 'PATCH', { role: e.target.value }), `${a.username} 已改为${roleName(e.target.value as Role)}`)}>{data.assignable.map(r => <option key={r} value={r}>{roleName(r)}</option>)}</select>}</td>
          <td>{a.disabled ? <span className="account-state off">已停用</span> : <span className="account-state on">正常</span>}</td>
          <td>{stamp(a.lastLoginAt)}</td><td>{stamp(a.createdAt)}</td>
          <td className="account-actions">{!self && <>
            <button className="text-button" disabled={busy} onClick={() => setResetting(a)}>重置密码</button>
            <button className="text-button" disabled={busy} onClick={() => act(() => request(`/api/accounts/${a.username}`, 'PATCH', { disabled: !a.disabled }), `${a.username} 已${a.disabled ? '启用' : '停用'}`)}>{a.disabled ? '启用' : '停用'}</button>
            <button className="text-button danger" disabled={busy} onClick={() => { if (confirm(`确定删除账号 ${a.username}？删除后不能恢复，该账号会立即退出登录。`)) void act(() => request(`/api/accounts/${a.username}`, 'DELETE'), `已删除 ${a.username}`); }}>删除</button>
          </>}</td>
        </tr>; })}
      </tbody></table></div>
      {!data.accounts.length && <div className="empty-message">还没有账号</div>}
    </section>}

    {data && superAdmin && <section className="account-card">
      <div className="row-between"><h2>角色管理</h2><button className="button" type="button" disabled={busy} onClick={() => setCreatingRole(true)}>新增角色</button></div>
      <div className="role-name-grid">{roles.map(role => <RoleNameEditor key={`${role}:${roleName(role)}`} role={role} name={roleName(role)} busy={busy} save={label => saveRole(role, { label }, '角色名称已保存')}/>)}</div>
    </section>}

    {data && superAdmin && <section className="account-card"><div className="row-between"><h2>标签访问权限</h2><span className="muted small">对该角色的所有账号生效</span></div>
      <div className="account-table-wrap"><table className="account-table permission-table"><thead><tr><th>标签</th>{roles.map(r => <th key={r}>{roleName(r)}</th>)}</tr></thead><tbody>
        {appTabs.map(tab => <tr key={tab}><td>{tabLabels[tab]}</td>{roles.map(r => <td key={r}>
          <label className="switch"><input type="checkbox" checked={data.roleAccess[r].tabs[tab]} disabled={busy || r === 'super_admin'} onChange={e => toggleTab(r, tab, e.target.checked)} aria-label={`${roleName(r)}访问${tabLabels[tab]}`}/><span/></label>
        </td>)}</tr>)}
      </tbody></table></div>
    </section>}

    {data && superAdmin && <section className="account-card"><div className="row-between"><h2>操作权限</h2></div>
      <div className="account-table-wrap"><table className="account-table permission-table"><thead><tr><th>权限</th>{roles.map(r => <th key={r}>{roleName(r)}</th>)}</tr></thead><tbody>
        {permissionKeys.map(key => <tr key={key}><td>{permissionLabels[key]}</td>{roles.map(r => <td key={r}>
          <label className="switch"><input type="checkbox" checked={data.rolePermissions[r][key]} disabled={busy || r === 'super_admin' || (key === 'accounts' && r !== 'admin')} onChange={e => togglePermission(r, key, e.target.checked)} aria-label={`${roleName(r)}：${permissionLabels[key]}`}/><span/></label>
        </td>)}</tr>)}
      </tbody></table></div>
    </section>}

    {data && superAdmin && <section className="account-card"><div className="row-between"><h2>登录记录</h2><span className="muted small">最近 100 次</span></div>
      <div className="account-table-wrap"><table className="account-table"><thead><tr><th>时间</th><th>账号</th><th>来源 IP</th><th>结果</th></tr></thead><tbody>
        {data.loginLog.map((l, i) => <tr key={i}><td>{stamp(l.at)}</td><td>{l.username}</td><td>{l.ip}</td><td>{l.success ? <span className="account-state on">成功</span> : <span className="account-state off">失败</span>}</td></tr>)}
      </tbody></table>{!data.loginLog.length && <div className="empty-message">还没有登录记录</div>}</div>
    </section>}

    {creatingRole && superAdmin && <CreateRoleDialog close={() => setCreatingRole(false)} onCreated={({ role, ...settings }) => {
      setData(current => current && { ...current, ...settings, assignable: Object.keys(settings.roleAccess) as Role[] });
      setRevision(value => value + 1);
      setCreatingRole(false);
      setNotice(`已创建角色「${settings.roleAccess[role].label}」`);
    }}/>}

    {resetting && <Dialog title={`重置 ${resetting.username} 的密码`} close={() => setResetting(null)}>
      <p className="muted small">该账号在所有设备上的登录会立即失效。</p>
      <NewPassword role={resetting.role} busy={busy} submitLabel="重置密码" onSubmit={password => act(() => request(`/api/accounts/${resetting.username}/password`, 'POST', { password }), `已重置 ${resetting.username} 的密码`).then(ok => { if (ok) setResetting(null); })}/>
    </Dialog>}
  </div>;
}
