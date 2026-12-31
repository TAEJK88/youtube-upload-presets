import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { applyOp, isClaimsOp } from '../lib/claims/ops';
import { mergeHandles, seedChannels, typedHandles, withoutHandle } from '../lib/collab-channels';
import { runMigrations } from '../lib/migrations';

describe('saved Collab channels', () => {
  it('one chip per channel whatever the capitals; the first spelling stays', () => {
    expect(mergeHandles(['@BLXD'], ['@blxd', '@b'])).toEqual(['@BLXD', '@b']);
    expect(withoutHandle(['@BLXD', '@b'], '@blxd')).toEqual(['@b']);
  });
  it('reads what is typed, and names what is not a handle', () => {
    expect(typedHandles('a, @b  @A')).toEqual({ handles: ['@a', '@b'], bad: [] });
    expect(typedHandles('@บีทไทย')).toEqual({ handles: ['@บีทไทย'], bad: [] });
    expect(typedHandles('https://youtube.com/@x @b')).toEqual({ handles: ['@b'], bad: ['@https://youtube.com/@x'] });
  });
  it('the first list: the box, then the invite links of every channel', () => {
    expect(seedChannels({ collabHandles: '@a, @b', 'collabLinks:UC1': { '@B': 'l', '@c': 'l' }, 'collabLinks:UC2': { '@d': 'l' }, collabLinks: { '@no': 'l' }, 'collabLinks:UC3': null })).toEqual(['@a', '@b', '@c', '@d']);
    expect(seedChannels({})).toEqual([]);
  });
  it('the list op takes them, like the trim queue, and nothing else', () => {
    const op = { op: 'list' as const, key: 'collabChannels', add: ['@b'], del: ['@a'] };
    expect(isClaimsOp(op)).toBe(true);
    expect(applyOp(['@a', '@c'], op)).toEqual(['@c', '@b']);
    expect(isClaimsOp({ ...op, key: 'collabHandles' })).toBe(false);
  });
});

describe('migration 6', () => {
  beforeEach(() => fakeBrowser.reset());
  it('channels invited before become chips, once', async () => {
    await fakeBrowser.storage.local.set({ presets: [{ id: 'p' }], schemaVersion: 5, collabHandles: '@a', 'collabLinks:UC1': { '@b': 'l' } });
    await runMigrations();
    expect((await fakeBrowser.storage.local.get('collabChannels')).collabChannels).toEqual(['@a', '@b']);
    await fakeBrowser.storage.local.set({ collabChannels: ['@a'], schemaVersion: 5 }); // @b forgotten since
    await runMigrations();
    expect((await fakeBrowser.storage.local.get('collabChannels')).collabChannels).toEqual(['@a']);
  });
});
