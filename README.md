<!-- ABOUTME: Main project README for reRun video rental POS system -->
<!-- ABOUTME: Overview, features, quick start, tech stack, and contribution links -->

# reRun

A retro CRT-styled point-of-sale system for independent video rental stores.

<!-- TODO: Add screenshot -->

## Features

- Checkout & returns with barcode or manual lookup
- Customer management with family member tracking
- Inventory management with TMDb integration for movie metadata
- Age restriction enforcement for rated content
- Lightspeed POS reference codes for reconciliation
- Automatic updates from GitHub releases
- Daily database backups with restore
- CRT green phosphor aesthetic

## Tech Stack

- **Server**: Hono
- **Client**: React 19, React Router v7
- **Database**: SQLite (better-sqlite3) with Drizzle ORM
- **Build**: Vite

## Quick Start

See [INSTALL.md](INSTALL.md) for full setup instructions. The application runs on port **1987**.

## Development

```bash
git clone https://github.com/nervous-net/reRun.git
cd reRun
npm install
npm run dev
```

Run tests:

```bash
npm run test:run
```

## Desktop app (Tauri)

reRun can also ship as a desktop app. A Tauri v2 shell (`src-tauri/`) runs the same server with a bundled Node runtime (a Tauri sidecar) and opens it in a native window. The database lives in the OS app-data folder (on macOS, `~/Library/Application Support/net.nervous.rerun/rerun.db`). Server logs go to the app log folder (on macOS, `~/Library/Logs/net.nervous.rerun/server.log`).

Prerequisites: Node (the version you build with is the version that ships), a Rust toolchain, and network access the first time, to download the official Node binary from nodejs.org.

```bash
npm run desktop:build   # stage server + Node sidecar, then `tauri build`
npm run desktop:dev     # stage, then run the shell in dev mode
```

The macOS bundle lands in `src-tauri/target/release/bundle/` (`macos/reRun.app` and `dmg/`). Builds are unsigned for now.

Optional environment variables for the launcher: `RERUN_PORT` (fixed port instead of a random free one) and `RERUN_DATA_DIR` (database folder instead of app-data). The desktop app does not use the in-app GitHub zip updater.

Desktop tests:

```bash
npm run test:rust                 # launcher unit tests
npm run test:integration:desktop  # staged server + bundled Node
npm run test:e2e:desktop          # launches the built reRun.app (run desktop:build first)
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for development setup, coding conventions, and how to submit pull requests.

## License

This project is licensed under the GPL-3.0-or-later — see [COPYING](COPYING) for details.
