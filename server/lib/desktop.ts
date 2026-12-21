// ABOUTME: Detects whether the server runs inside the Tauri desktop app
// ABOUTME: The desktop launcher sets RERUN_DESKTOP=1 when it spawns the Node sidecar

export function isDesktopMode(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.RERUN_DESKTOP === '1';
}
