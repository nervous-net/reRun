// ABOUTME: Integration test for the staged desktop server directory run by the real Node sidecar
// ABOUTME: Boots src-tauri/resources/server with a temp DB and fixed port, then checks / and API routes

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { sidecarNodePath, stagedServerDir, waitForHttp } from './helpers';

const PORT = 19870;
const base = `http://127.0.0.1:${PORT}`;

describe('staged desktop server', () => {
  let child: ChildProcess;
  let dataDir: string;
  let output = '';

  beforeAll(async () => {
    const node = sidecarNodePath();
    for (const p of [node, path.join(stagedServerDir, 'server.mjs')]) {
      if (!fs.existsSync(p)) throw new Error(`${p} missing: run \`npm run desktop:stage\` first`);
    }
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rerun-staged-'));
    child = spawn(node, ['server.mjs'], {
      cwd: stagedServerDir,
      env: {
        PATH: process.env.PATH,
        PORT: String(PORT),
        DB_PATH: path.join(dataDir, 'rerun.db'),
        NODE_ENV: 'production',
        RERUN_DESKTOP: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout!.on('data', (d) => (output += d));
    child.stderr!.on('data', (d) => (output += d));
    await waitForHttp(`${base}/api/health`, 15000);
  }, 20000);

  afterAll(() => {
    child?.kill();
    if (dataDir) fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it('serves the client at /', async () => {
    const res = await fetch(`${base}/`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('<div id="root">');
  });

  it('serves the API with the package version', async () => {
    const res = await fetch(`${base}/api/health`);
    expect(res.status).toBe(200);
    const pkg = JSON.parse(fs.readFileSync(path.join(stagedServerDir, 'package.json'), 'utf-8'));
    expect(await res.json()).toMatchObject({ status: 'ok', version: pkg.version });
  });

  it('reads and writes the SQLite database through better-sqlite3', async () => {
    const res = await fetch(`${base}/api/customers`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ data: [], total: 0 });
    expect(fs.existsSync(path.join(dataDir, 'rerun.db'))).toBe(true);
    const migrations = fs.readdirSync(path.join(stagedServerDir, 'drizzle')).filter((f) => f.endsWith('.sql'));
    expect(output).toContain(`Applied ${migrations.length} migration(s)`);
  });

  it('refuses zip/PM2 updates in desktop mode', async () => {
    const res = await fetch(`${base}/api/update/install`, { method: 'POST' });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/desktop app/i);
  });
});
