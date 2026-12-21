// ABOUTME: End-to-end test that launches the built reRun.app, checks its server, and quits it
// ABOUTME: Run `npm run desktop:build` first; verifies the Node sidecar does not outlive the app

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, execSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { repoRoot, waitForHttp } from './helpers';

const appBundle = path.join(repoRoot, 'src-tauri', 'target', 'release', 'bundle', 'macos', 'reRun.app');
const appBinary = path.join(appBundle, 'Contents', 'MacOS', 'rerun-desktop');
const PORT = 19872;
const base = `http://127.0.0.1:${PORT}`;

function childPids(pid: number): number[] {
  try {
    return execSync(`pgrep -P ${pid}`, { encoding: 'utf-8' }).trim().split('\n').filter(Boolean).map(Number);
  } catch {
    return []; // pgrep exits 1 when there are no children
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitFor(check: () => boolean, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) return true;
    await new Promise((r) => setTimeout(r, 200));
  }
  return check();
}

describe.runIf(process.platform === 'darwin')('reRun.app (built desktop bundle)', () => {
  let app: ChildProcess;
  let dataDir: string;
  let sidecarPids: number[] = [];

  beforeAll(async () => {
    if (!fs.existsSync(appBinary)) {
      throw new Error(`${appBinary} missing: run \`npm run desktop:build\` first`);
    }
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rerun-e2e-'));
    app = spawn(appBinary, [], {
      env: { ...process.env, RERUN_PORT: String(PORT), RERUN_DATA_DIR: dataDir },
      stdio: 'ignore',
    });
    await waitForHttp(`${base}/api/health`, 30000);
    sidecarPids = childPids(app.pid!);
  }, 40000);

  afterAll(() => {
    // Safety net if a test failed before the quit test ran
    if (app && isAlive(app.pid!)) app.kill('SIGKILL');
    for (const pid of sidecarPids) if (isAlive(pid)) process.kill(pid, 'SIGKILL');
    if (dataDir) fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it('serves the client at /', async () => {
    const res = await fetch(`${base}/`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('<div id="root">');
  });

  it('serves API routes backed by the app-data database', async () => {
    const health = await fetch(`${base}/api/health`);
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({ status: 'ok', name: 'reRun' });

    const customers = await fetch(`${base}/api/customers`);
    expect(customers.status).toBe(200);
    expect(fs.existsSync(path.join(dataDir, 'rerun.db'))).toBe(true);
  });

  it('runs the server as a Node sidecar child of the app', () => {
    expect(sidecarPids).toHaveLength(1);
    const command = execSync(`ps -o comm= -p ${sidecarPids[0]}`, { encoding: 'utf-8' }).trim();
    expect(command).toMatch(/reRun\.app\/Contents\/MacOS\/node$/);
  });

  it('stops the Node sidecar when the app quits', async () => {
    // Target the bundle by path: quitting by bundle id could hit an installed copy in /Applications
    execSync(`osascript -e 'tell application "${appBundle}" to quit'`);
    expect(await waitFor(() => !isAlive(app.pid!), 15000)).toBe(true);
    expect(await waitFor(() => sidecarPids.every((pid) => !isAlive(pid)), 5000)).toBe(true);
    await expect(fetch(`${base}/api/health`)).rejects.toThrow();
  }, 25000);
});
