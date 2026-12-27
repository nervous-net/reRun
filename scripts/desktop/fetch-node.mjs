// ABOUTME: Places an official, self-contained Node binary in src-tauri/binaries as the Tauri sidecar
// ABOUTME: Matches the running Node version (so better-sqlite3's native ABI matches) and verifies SHA-256

import { execSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const binDir = path.join(root, 'src-tauri', 'binaries');
const version = process.version;

// Package-manager builds of node (e.g. Homebrew) link against dylibs that won't exist on
// other machines, so we ship the official nodejs.org build of the same version instead.
const NODE_DIST = {
  'darwin-arm64': 'darwin-arm64',
  'darwin-x64': 'darwin-x64',
  'linux-x64': 'linux-x64',
  'linux-arm64': 'linux-arm64',
};

function hostTriple() {
  const out = execSync('rustc -vV', { encoding: 'utf-8' });
  const line = out.split('\n').find((l) => l.startsWith('host:'));
  if (!line) throw new Error('Could not read host target triple from `rustc -vV`');
  return line.slice('host:'.length).trim();
}

async function download(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed (${res.status}): ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

async function main() {
  const dist = NODE_DIST[`${process.platform}-${process.arch}`];
  if (!dist) throw new Error(`No Node sidecar mapping for ${process.platform}-${process.arch}`);

  const target = path.join(binDir, `node-${hostTriple()}`);
  if (fs.existsSync(target)) {
    const existing = execSync(`"${target}" --version`, { encoding: 'utf-8' }).trim();
    if (existing === version) {
      console.log(`[node] sidecar ${path.relative(root, target)} already ${version}`);
      return;
    }
  }

  const name = `node-${version}-${dist}`;
  const base = `https://nodejs.org/dist/${version}`;
  console.log(`[node] downloading ${name}.tar.gz`);
  const [tarball, sums] = await Promise.all([
    download(`${base}/${name}.tar.gz`),
    download(`${base}/SHASUMS256.txt`).then((b) => b.toString('utf-8')),
  ]);

  const expected = sums.split('\n').find((l) => l.endsWith(`  ${name}.tar.gz`))?.split(/\s+/)[0];
  const actual = crypto.createHash('sha256').update(tarball).digest('hex');
  if (!expected || expected !== actual) {
    throw new Error(`Checksum mismatch for ${name}.tar.gz (expected ${expected}, got ${actual})`);
  }

  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rerun-node-'));
  try {
    const tarPath = path.join(work, `${name}.tar.gz`);
    fs.writeFileSync(tarPath, tarball);
    execSync(`tar -xzf "${tarPath}" -C "${work}" "${name}/bin/node"`);
    fs.mkdirSync(binDir, { recursive: true });
    fs.copyFileSync(path.join(work, name, 'bin', 'node'), target);
    fs.chmodSync(target, 0o755);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
  console.log(`[node] sidecar ready at ${path.relative(root, target)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
