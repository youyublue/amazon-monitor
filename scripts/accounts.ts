// Accounts for the public address (https://monitor.youyublue.top).
//   node scripts/accounts.ts list
//   node scripts/accounts.ts add <username> super_admin|admin|member   (asks for the password, hidden)
//   node scripts/accounts.ts passwd <username>               (asks for the new password; logs that account out)
//   node scripts/accounts.ts remove <username>
// Safe to run while the service is running.
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Accounts } from '../server/auth.ts';

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = process.env.MONITOR_DATA_DIR ? path.resolve(process.env.MONITOR_DATA_DIR) : path.join(project, 'data');
const db = new DatabaseSync(path.join(dataDir, 'monitor.sqlite'));
db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
const accounts = new Accounts(db);
const [command, username, role] = process.argv.slice(2);

// Reads a line from the terminal without echoing it.
function hidden(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const input = process.stdin;
    if (!input.isTTY) { reject(new Error('请在终端里直接运行，以便隐藏输入密码')); return; }
    process.stdout.write(prompt); input.setRawMode(true); input.resume(); input.setEncoding('utf8');
    let value = '';
    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === '\r' || char === '\n') { input.setRawMode(false); input.pause(); input.off('data', onData); process.stdout.write('\n'); resolve(value); return; }
        if (char === '\u0003') { input.setRawMode(false); process.stdout.write('\n'); process.exit(130); }
        if (char === '\u007f') value = value.slice(0, -1); else value += char;
      }
    };
    input.on('data', onData);
  });
}
async function askPassword() {
  const first = await hidden('密码（成员至少 8 位、管理员至少 12 位，含大写、小写、数字、符号中的至少两种）：'); const second = await hidden('再输入一次：');
  if (first !== second) throw new Error('两次输入的密码不一致');
  return first;
}

try {
  if (command === 'list') {
    const rows = accounts.list();
    const labels = accounts.roleAccess();
    console.log(rows.length ? rows.map(a => `${a.username}\t${labels[a.role]?.label ?? a.role}${a.disabled ? '（已停用）' : ''}\t创建于 ${a.createdAt.slice(0, 10)}\t上次登录 ${a.lastLoginAt ? a.lastLoginAt.slice(0, 16).replace('T', ' ') : '—'}`).join('\n') : '还没有账号');
  } else if (command === 'add' && username && accounts.hasRole(role)) {
    await accounts.add(username, await askPassword(), role);
    console.log(`已创建账号 ${username}（${accounts.roleAccess()[role].label}）`);
  } else if (command === 'passwd' && username) {
    await accounts.setPassword(username, await askPassword());
    console.log(`已修改 ${username} 的密码，原有登录已全部失效`);
  } else if (command === 'remove' && username) {
    console.log(accounts.remove(username) ? `已删除账号 ${username}` : `账号 ${username} 不存在`);
  } else {
    console.log('用法：\n  node scripts/accounts.ts list\n  node scripts/accounts.ts add <用户名> super_admin|admin|member\n  node scripts/accounts.ts passwd <用户名>\n  node scripts/accounts.ts remove <用户名>');
  }
} catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
finally { db.close(); }
