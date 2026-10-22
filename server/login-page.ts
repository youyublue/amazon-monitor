// Login page for the public address; self-contained so it works before anything else is allowed.
export const loginPage = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>登录 · 星图</title><link rel="icon" type="image/svg+xml" href="/logo.svg?v=2">
<style>
:root{--bg:#f2f4f7;--card:#fff;--text:#0a0a0a;--muted:#6b6b6b;--line:#e3e6eb;--control:#d4d7dc;--accent:#141414;--on-accent:#fff;--error:#c4242a}
@media (prefers-color-scheme:dark){:root{--bg:#121315;--card:#1b1c1f;--text:#f2f2f2;--muted:#9a9a9a;--line:#2a2c30;--control:#3a3d42;--accent:#f2f2f2;--on-accent:#0a0a0a;--error:#f2a7a3}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--text);font:14px/20px -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;padding:16px;-webkit-font-smoothing:antialiased}
form{width:100%;max-width:340px;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:28px}
.brand{display:flex;align-items:center;gap:10px;font-size:18px;font-weight:700;margin-bottom:24px}.brand img{width:28px;height:28px}
label{display:block;font-size:13px;color:var(--muted);margin:14px 0 6px}
input{width:100%;height:40px;padding:0 12px;border:1px solid var(--control);border-radius:6px;background:transparent;color:var(--text);font:inherit}
input:focus{outline:none;border-color:var(--text);box-shadow:0 0 0 1px var(--text)}
button{margin-top:22px;width:100%;height:40px;border:0;border-radius:6px;background:var(--accent);color:var(--on-accent);font:inherit;font-weight:600;cursor:pointer}
button:disabled{opacity:.6}.error{color:var(--error);font-size:13px;min-height:20px;margin-top:12px}
</style></head><body>
<form id="login"><div class="brand"><img src="/logo.svg" alt="">星图</div>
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
