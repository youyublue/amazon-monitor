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
