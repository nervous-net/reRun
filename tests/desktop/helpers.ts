// ABOUTME: Shared helpers for desktop (Tauri) integration and e2e tests
// ABOUTME: Resolves the Node sidecar path and polls local HTTP endpoints until they respond

import { execSync } from 'node:child_process';
import path from 'node:path';

export const repoRoot = path.resolve(__dirname, '..', '..');
export const stagedServerDir = path.join(repoRoot, 'src-tauri', 'resources', 'server');

export function sidecarNodePath(): string {
  const host = execSync('rustc -vV', { encoding: 'utf-8' })
    .split('\n')
    .find((l) => l.startsWith('host:'))!
    .slice('host:'.length)
    .trim();
  return path.join(repoRoot, 'src-tauri', 'binaries', `node-${host}`);
}

export async function waitForHttp(url: string, timeoutMs: number): Promise<Response> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      return await fetch(url);
    } catch (err) {
      lastError = err;
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  throw new Error(`Timed out waiting for ${url}: ${String(lastError)}`);
}
