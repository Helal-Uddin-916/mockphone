// Stops MockPhone and the project that it started. Windows does not stop the second one by itself.
import { spawnSync } from 'node:child_process';

export function stop(child) {
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f']);
  else child.kill();
}
