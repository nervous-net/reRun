// ABOUTME: Builds and stages a self-contained reRun server directory for the Tauri desktop bundle
// ABOUTME: Output: src-tauri/resources/server with the bundled server, client, migrations, and better-sqlite3

import { build } from 'esbuild';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const outDir = path.join(root, 'src-tauri', 'resources', 'server');
const require = createRequire(path.join(root, 'package.json'));

// Native packages the bundle loads at runtime, plus their runtime dependency chain
const RUNTIME_PACKAGES = ['better-sqlite3', 'bindings', 'file-uri-to-path'];

function copyPackage(name) {
  const src = path.dirname(require.resolve(`${name}/package.json`));
  const dest = path.join(outDir, 'node_modules', name);
  if (name === 'better-sqlite3') {
    // Only what loads at runtime: the JS wrapper and the compiled addon (skip C sources)
    fs.mkdirSync(path.join(dest, 'build', 'Release'), { recursive: true });
    fs.copyFileSync(path.join(src, 'package.json'), path.join(dest, 'package.json'));
    fs.copyFileSync(path.join(src, 'LICENSE'), path.join(dest, 'LICENSE'));
    fs.cpSync(path.join(src, 'lib'), path.join(dest, 'lib'), { recursive: true });
    fs.copyFileSync(
      path.join(src, 'build', 'Release', 'better_sqlite3.node'),
      path.join(dest, 'build', 'Release', 'better_sqlite3.node'),
    );
  } else {
    fs.cpSync(src, dest, { recursive: true });
  }
}

async function main() {
  console.log('[stage] building client (vite build)');
  execSync('npx vite build', { cwd: root, stdio: 'inherit' });

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  console.log('[stage] bundling server (esbuild)');
  await build({
    entryPoints: [path.join(root, 'server', 'index.ts')],
    outfile: path.join(outDir, 'server.mjs'),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    external: ['better-sqlite3'],
    // CommonJS dependencies (dotenv, etc.) call require() for Node builtins
    banner: {
      js: "import { createRequire as __rerunCreateRequire } from 'node:module'; const require = __rerunCreateRequire(import.meta.url);",
    },
    logLevel: 'warning',
  });

  // The server reads package.json (version), dist/client, and drizzle/ relative to its cwd
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf-8'));
  fs.writeFileSync(
    path.join(outDir, 'package.json'),
    JSON.stringify({ name: pkg.name, version: pkg.version, private: true, type: 'module' }, null, 2) + '\n',
  );
  fs.cpSync(path.join(root, 'dist', 'client'), path.join(outDir, 'dist', 'client'), { recursive: true });
  fs.cpSync(path.join(root, 'drizzle'), path.join(outDir, 'drizzle'), { recursive: true });

  for (const name of RUNTIME_PACKAGES) copyPackage(name);

  console.log(`[stage] staged server v${pkg.version} at ${path.relative(root, outDir)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
