import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);
// AppKit through JavaScript for Automation: no Apple events, so no permission prompt.
const jxa = async (code: string) => (await exec('/usr/bin/osascript', ['-l', 'JavaScript', '-e', code], { timeout: 3000 })).stdout.trim();

// The app the user is working in (by process id, so their own Chrome is told apart from ours).
export async function frontmostPid(): Promise<number | null> {
  if (process.platform !== 'darwin') return null;
  try { const pid = Number(await jxa("ObjC.import('AppKit'); String($.NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier)")); return Number.isSafeInteger(pid) && pid > 0 ? pid : null; }
  catch { return null; }
}
export async function activatePid(pid: number) {
  if (process.platform !== 'darwin' || !Number.isSafeInteger(pid)) return;
  try { await jxa(`ObjC.import('AppKit'); const app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(${pid}); app.isNil() ? '' : String(app.activateWithOptions($.NSApplicationActivateIgnoringOtherApps))`); }
  catch { /* Giving focus back is a courtesy; collection does not depend on it. */ }
}
// Hidden (⌘H) apps have no window anywhere on screen; the page keeps loading and running.
export async function hidePid(pid: number) {
  if (process.platform !== 'darwin' || !Number.isSafeInteger(pid)) return;
  try { await jxa(`ObjC.import('AppKit'); const app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(${pid}); app.isNil() ? '' : String(app.hide)`); } catch { /* best effort */ }
}
export async function unhidePid(pid: number) {
  if (process.platform !== 'darwin' || !Number.isSafeInteger(pid)) return;
  try { await jxa(`ObjC.import('AppKit'); const app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(${pid}); app.isNil() ? '' : String(app.unhide)`); } catch { /* best effort */ }
}
// The browser process (not a renderer/helper) started with this profile directory.
export async function chromePid(userDataDir: string): Promise<number | null> {
  try {
    const { stdout } = await exec('/bin/ps', ['-axo', 'pid=,args='], { maxBuffer: 8 * 1024 * 1024 });
    const line = stdout.split('\n').find(l => l.includes(`--user-data-dir=${userDataDir}`) && !l.includes('--type='));
    const pid = Number(line?.trim().split(/\s+/)[0]); return Number.isSafeInteger(pid) && pid > 0 ? pid : null;
  } catch { return null; }
}
