// ABOUTME: Service for checking GitHub releases for app updates
// ABOUTME: Polls periodically, compares semver, caches update status in memory

import fs from 'fs';
import path from 'path';

const GITHUB_REPO = 'nervous-net/reRun';
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours

interface UpdateInfo {
  version: string;
  downloadUrl: string;
  tagName: string;
}

interface UpdateStatus {
  currentVersion: string;
  availableUpdate: UpdateInfo | null;
  lastChecked: string | null;
  updating: boolean;
  lastError: string | null;
}

let cachedStatus: UpdateStatus = {
  currentVersion: '',
  availableUpdate: null,
  lastChecked: null,
  updating: false,
  lastError: null,
};

let checkTimer: ReturnType<typeof setInterval> | null = null;
let logFilePath: string | null = null;

export function isNewerVersion(current: string, remote: string): boolean {
  const clean = (v: string) => v.replace(/^v/, '');
  const [cMajor, cMinor, cPatch] = clean(current).split('.').map(Number);
  const [rMajor, rMinor, rPatch] = clean(remote).split('.').map(Number);

  if (rMajor !== cMajor) return rMajor > cMajor;
  if (rMinor !== cMinor) return rMinor > cMinor;
  return rPatch > cPatch;
}

export function parseGitHubRelease(release: any): UpdateInfo | null {
  const tag = release.tag_name;
  const zipAsset = release.assets?.find((a: any) => a.name.endsWith('.zip'));
  if (!zipAsset) return null;

  return {
    version: tag.replace(/^v/, ''),
    downloadUrl: zipAsset.browser_download_url,
    tagName: tag,
  };
}

export async function checkForUpdates(currentVersion: string): Promise<UpdateInfo | null> {
  try {
    const url = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;
    const res = await fetch(url, {
      headers: { Accept: 'application/vnd.github.v3+json', 'User-Agent': 'reRun-updater' },
    });
    if (!res.ok) {
      console.warn(`[UPDATE] GitHub API returned ${res.status} for ${url}`);
      return null;
    }

    const release = await res.json();
    const info = parseGitHubRelease(release);
    if (!info) {
      console.warn('[UPDATE] No .zip asset found in latest release');
      return null;
    }

    console.log(`[UPDATE] Current: v${currentVersion}, Latest: v${info.version}, Update available: ${isNewerVersion(currentVersion, info.version)}`);
    return isNewerVersion(currentVersion, info.version) ? info : null;
  } catch (err) {
    console.warn('[UPDATE] Failed to check for updates:', err instanceof Error ? err.message : err);
    return null;
  }
}

export async function forceCheck(): Promise<UpdateStatus> {
  if (!cachedStatus.currentVersion) {
    return { ...cachedStatus };
  }
  const update = await checkForUpdates(cachedStatus.currentVersion);
  cachedStatus.availableUpdate = update;
  cachedStatus.lastChecked = new Date().toISOString();
  return { ...cachedStatus };
}

export function readLastError(logPath: string): string | null {
  try {
    if (!fs.existsSync(logPath)) return null;
    const content = fs.readFileSync(logPath, 'utf-8').trimEnd();
    const lastLine = content.split('\n').pop() ?? '';
    const match = lastLine.match(/\] (UPDATE FAILED: .+)$/);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

export function getUpdateStatus(): UpdateStatus {
  if (cachedStatus.updating && logFilePath) {
    const error = readLastError(logFilePath);
    if (error) {
      cachedStatus.lastError = error;
      cachedStatus.updating = false;
    }
  }
  return { ...cachedStatus };
}

export function setUpdating(updating: boolean): void {
  cachedStatus.updating = updating;
  if (updating) {
    cachedStatus.lastError = null;
  }
}

export function setCurrentVersion(currentVersion: string): void {
  cachedStatus.currentVersion = currentVersion;
}

export function startUpdateChecker(currentVersion: string, dataDir?: string): void {
  setCurrentVersion(currentVersion);
  if (dataDir) {
    logFilePath = path.join(dataDir, 'update.log');
  }

  async function check() {
    const update = await checkForUpdates(currentVersion);
    cachedStatus.availableUpdate = update;
    cachedStatus.lastChecked = new Date().toISOString();
  }

  // Check immediately on startup
  check();

  // Then check every 6 hours
  checkTimer = setInterval(check, CHECK_INTERVAL_MS);
}

export function stopUpdateChecker(): void {
  if (checkTimer) {
    clearInterval(checkTimer);
    checkTimer = null;
  }
}
