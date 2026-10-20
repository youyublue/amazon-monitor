// Login page for the public address; self-contained so it works before anything else is allowed.
export const loginPage = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>登录 · ASIN 日记</title>
<style>
:root{--bg:#f4f5f2;--card:#fff;--text:#1d2b25;--muted:#6b7570;--line:#dde2dc;--accent:#1f3d33;--error:#b3261e}
@media (prefers-color-scheme:dark){:root{--bg:#141816;--card:#1d2320;--text:#e7ece8;--muted:#9aa59f;--line:#2e3632;--accent:#9cc9b4;--error:#f2b8b5}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--text);font:15px/1.5 -apple-system,BlinkMacSystemFont,"PingFang SC","Helvetica Neue",sans-serif;padding:16px}
form{width:100%;max-width:360px;background:var(--card);border:1px solid var(--line);border-radius:14px;padding:28px}
h1{font-size:20px;margin:0 0 4px}p{margin:0 0 20px;color:var(--muted);font-size:13px}
label{display:block;font-size:13px;color:var(--muted);margin:14px 0 6px}
input{width:100%;padding:10px 12px;border:1px solid var(--line);border-radius:8px;background:transparent;color:var(--text);font:inherit}
button{margin-top:20px;width:100%;padding:11px;border:0;border-radius:8px;background:var(--accent);color:var(--bg);font:inherit;font-weight:600;cursor:pointer}
button:disabled{opacity:.6}.error{color:var(--error);font-size:13px;min-height:20px;margin-top:12px}
</style></head><body>
<form id="login"><h1>ASIN 日记</h1><p>请输入账号和密码</p>
<label for="u">用户名</label><input id="u" name="username" autocomplete="username" autocapitalize="none" required>
<label for="p">密码</label><input id="p" name="password" type="password" autocomplete="current-password" required>
<button>登录</button><div class="error" id="e" role="alert"></div></form>
<script>
document.getElementById('login').addEventListener('submit', async event => {
  event.preventDefault(); const button = event.target.querySelector('button'); const error = document.getElementById('e');
  button.disabled = true; error.textContent = '';
  try {
    const response = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: document.getElementById('u').value.trim().toLowerCase(), password: document.getElementById('p').value }) });
    const result = await response.json().catch(() => ({}));
    if (response.ok) { location.href = '/'; return; }
    error.textContent = result.error || '登录失败，请重试';
  } catch { error.textContent = '网络异常，请重试'; }
  button.disabled = false;
});
</script></body></html>`;
