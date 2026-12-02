import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { stampBuild } from '../wxt.config';

// build-id.txt tells lib/self-reload.ts that a new local build landed. Only the local
// auto-update's staged builds (scripts/auto-update.sh sets YTUP_OUT_DIR) carry it: the release
// zip may hold only what scripts/release-check.mjs allows.
const dirs: string[] = [];
const dir = () => {
  const d = mkdtempSync(join(tmpdir(), 'ytup-stamp-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('build stamp', () => {
  it('a staged auto-update build gets build-id.txt with the build time', async () => {
    const d = dir();
    await stampBuild(d, true);
    expect(readFileSync(join(d, 'build-id.txt'), 'utf8')).toMatch(/^\d{13}$/);
  });

  it('any other build (npm run build, the release zip) has none', async () => {
    const d = dir();
    await stampBuild(d, false);
    expect(existsSync(join(d, 'build-id.txt'))).toBe(false);
  });
});
