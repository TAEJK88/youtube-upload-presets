import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { BUILD_KEY, reloadIfRebuilt } from '../lib/self-reload';

const disk = (id: string | null) =>
  vi.fn(async () => (id === null ? new Response('', { status: 404 }) : new Response(id + '\n'))) as unknown as typeof fetch;
const deps = (id: string | null, held = false) => ({ fetch: disk(id), held: vi.fn(async () => held), reload: vi.fn() });

beforeEach(() => fakeBrowser.reset());

describe('reloadIfRebuilt', () => {
  it('records the loaded build on the first check and does not reload', async () => {
    const d = deps('100');
    expect(await reloadIfRebuilt(d)).toBe(false);
    expect((await browser.storage.session.get(BUILD_KEY))[BUILD_KEY]).toBe('100');
    expect(d.reload).not.toHaveBeenCalled();
  });

  it('does nothing while the folder still holds the loaded build', async () => {
    await browser.storage.session.set({ [BUILD_KEY]: '100' });
    const d = deps('100');
    expect(await reloadIfRebuilt(d)).toBe(false);
    expect(d.reload).not.toHaveBeenCalled();
  });

  it('reloads once a new build landed and no run holds the lock', async () => {
    await browser.storage.session.set({ [BUILD_KEY]: '100' });
    const d = deps('200');
    expect(await reloadIfRebuilt(d)).toBe(true);
    expect(d.reload).toHaveBeenCalledOnce();
  });

  it('waits while an upload or Reschedule run holds the lock', async () => {
    await browser.storage.session.set({ [BUILD_KEY]: '100' });
    const d = deps('200', true);
    expect(await reloadIfRebuilt(d)).toBe(false);
    expect(d.reload).not.toHaveBeenCalled();
  });

  it('waits while a build is under way (no build-id.txt yet)', async () => {
    await browser.storage.session.set({ [BUILD_KEY]: '100' });
    const d = deps(null);
    expect(await reloadIfRebuilt(d)).toBe(false);
    expect(d.held).not.toHaveBeenCalled();
    expect(d.reload).not.toHaveBeenCalled();
  });

  it('a fetch that throws is a check skipped, not a reload', async () => {
    await browser.storage.session.set({ [BUILD_KEY]: '100' });
    const d = { ...deps('200'), fetch: vi.fn(async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch };
    expect(await reloadIfRebuilt(d)).toBe(false);
    expect(d.reload).not.toHaveBeenCalled();
  });
});
