// ABOUTME: Tests for desktop-mode detection used by the Tauri-packaged build
// ABOUTME: Verifies RERUN_DESKTOP=1 is the only value that switches desktop mode on

import { describe, it, expect } from 'vitest';
import { isDesktopMode } from '../../../server/lib/desktop.js';

describe('isDesktopMode', () => {
  it('is true when RERUN_DESKTOP is "1"', () => {
    expect(isDesktopMode({ RERUN_DESKTOP: '1' })).toBe(true);
  });

  it('is false when RERUN_DESKTOP is unset', () => {
    expect(isDesktopMode({})).toBe(false);
  });

  it('is false for other values', () => {
    expect(isDesktopMode({ RERUN_DESKTOP: '0' })).toBe(false);
    expect(isDesktopMode({ RERUN_DESKTOP: '' })).toBe(false);
  });
});
