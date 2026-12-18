import { describe, expect, it } from 'vitest';
import { channelKeys, isClaimsKey, splitKey } from '../lib/claims/keys';
import { applyOp, isClaimsOp, opKey, SONGS_CSV_MAX } from '../lib/claims/ops';

describe('copyright keys', () => {
  it('knows the per-channel and global keys, and nothing else', () => {
    expect(splitKey('claimScan:UCabc_-1')).toEqual({ name: 'claimScan', ch: 'UCabc_-1' });
    expect(splitKey('cfg')).toEqual({ name: 'cfg', ch: null });
    expect(isClaimsKey('claimScan:unknown')).toBe(true);
    for (const bad of ['settings', 'presets', 'tabLock:UC1', 'claimScan:', 'claimScan:../x', 'claimScan', 7]) expect(isClaimsKey(bad)).toBe(false);
    expect(channelKeys('UC1')).toContain('trimRun:UC1');
    expect(channelKeys('UC1')).toContain('songHistory');
  });
});

describe('ops', () => {
  it('set replaces, and undefined removes', () => {
    expect(applyOp({ a: 1 }, { op: 'set', key: 'cfg', value: { b: 2 } })).toEqual({ b: 2 });
    expect(applyOp({ a: 1 }, { op: 'set', key: 'cfg', value: undefined })).toBe(undefined);
  });

  it('merge adds and replaces entries; null removes one', () => {
    expect(applyOp({ a: 1, b: 2 }, { op: 'merge', key: 'trimResults:UC1', entries: { b: 3, c: 4, a: null } })).toEqual({ b: 3, c: 4 });
    expect(applyOp(undefined, { op: 'merge', key: 'autopilot:UC1', entries: { on: true } })).toEqual({ on: true });
  });

  it('list adds once and removes', () => {
    expect(applyOp(['a', 'b'], { op: 'list', key: 'trimQueue:UC1', add: ['b', 'c'], del: ['a'] })).toEqual(['b', 'c']);
  });

  it('runItem changes one item, and only in an active run when asked', () => {
    const run = { active: true, items: [{ key: 'v:c1', state: 'pending', msg: '' }, { key: 'v:c2', state: 'pending', msg: '' }] };
    expect(applyOp(run, { op: 'runItem', key: 'trimRun:UC1', by: 'key', id: 'v:c2', state: 'saved', msg: '0:10–0:20', onlyActive: true }))
      .toEqual({ active: true, items: [run.items[0], { key: 'v:c2', state: 'saved', msg: '0:10–0:20' }] });
    const stopped = { ...run, active: false };
    expect(applyOp(stopped, { op: 'runItem', key: 'trimRun:UC1', by: 'key', id: 'v:c2', state: 'saved', msg: '', onlyActive: true })).toEqual(stopped);
  });

  it('songs ops run the reducers on a copy', () => {
    const cur = {};
    const next = applyOp(cur, { op: 'songs', songs: { fn: 'record', rows: [{ song: 'S', artists: '', label: '', claimant: '', type: '', videoId: 'v', video: 'M', impact: '' }], chName: 'C', now: '2026-10-01T00:00:00Z' } }) as Record<string, unknown>;
    expect(Object.keys(next)).toEqual(['s|']);
    expect(cur).toEqual({});
    expect(applyOp(next, { op: 'songs', songs: { fn: 'delete', key: 's|' } })).toEqual({});
    expect(applyOp(next, { op: 'songs', songs: { fn: 'clear' } })).toEqual({});
    expect(opKey({ op: 'songs', songs: { fn: 'clear' } })).toBe('songHistory');
  });

  it("isClaimsOp refuses Auto-pilot for 'unknown': a tab that doesn't know its channel yet has none to run", () => {
    expect(isClaimsOp({ op: 'set', key: 'autopilot:unknown', value: { on: true, next: 0 } })).toBe(false);
    expect(isClaimsOp({ op: 'merge', key: 'autopilot:unknown', entries: { on: true } })).toBe(false);
    expect(isClaimsOp({ op: 'set', key: 'autopilot:UC1', value: { on: true, next: 0 } })).toBe(true);
    expect(isClaimsOp({ op: 'set', key: 'claimScan:unknown', value: {} })).toBe(true); // the userscript's own key before ytcfg (4625)
  });

  it('isClaimsOp refuses other keys, the wrong op for a key, and prototype keys', () => {
    expect(isClaimsOp({ op: 'set', key: 'claimScan:UC1', value: {} })).toBe(true);
    expect(isClaimsOp({ op: 'set', key: 'settings', value: {} })).toBe(false);
    expect(isClaimsOp({ op: 'merge', key: 'claimScan:UC1', entries: {} })).toBe(false); // scans are written whole
    expect(isClaimsOp({ op: 'merge', key: 'cfg', entries: JSON.parse('{"__proto__":{"x":1}}') })).toBe(false);
    expect(isClaimsOp({ op: 'list', key: 'trimResults:UC1', add: ['a'] })).toBe(false);
    expect(isClaimsOp({ op: 'list', key: 'trimQueue:UC1', add: [1] })).toBe(false);
    expect(isClaimsOp({ op: 'runItem', key: 'trimRun:UC1', by: 'title', id: 'x', state: 's', msg: '' })).toBe(false);
    expect(isClaimsOp({ op: 'songs', songs: { fn: 'import', text: 'x', now: 'n' } })).toBe(true);
    // a songs CSV over the limit never reaches the one writer (T8 review I2); 16 MB (re-review R2)
    expect(SONGS_CSV_MAX).toBe(16 * 1024 * 1024);
    expect(isClaimsOp({ op: 'songs', songs: { fn: 'import', text: 'x'.repeat(SONGS_CSV_MAX), now: 'n' } })).toBe(true);
    expect(isClaimsOp({ op: 'songs', songs: { fn: 'import', text: 'x'.repeat(SONGS_CSV_MAX + 1), now: 'n' } })).toBe(false);
    expect(isClaimsOp({ op: 'songs', songs: { fn: 'eval' } })).toBe(false);
    expect(isClaimsOp(null)).toBe(false);
  });

  it('isClaimsOp checks the runItem fields (review m2)', () => {
    const ok = { op: 'runItem', key: 'trimRun:UC1', by: 'key', id: 'x', state: 's', msg: '' };
    expect(isClaimsOp(ok)).toBe(true);
    expect(isClaimsOp({ ...ok, onlyActive: true })).toBe(true);
    for (const bad of [{ id: 1 }, { state: 1 }, { msg: null }, { onlyActive: 'yes' }, { key: 'trimQueue:UC1' }]) expect(isClaimsOp({ ...ok, ...bad })).toBe(false);
  });

  it('isClaimsOp keeps prototype names out of every key the song reducers use (review I1)', () => {
    const row = { song: 'S', artists: 'A', label: '', claimant: '', type: '', videoId: 'v', video: 'M', impact: '' };
    const rec = (r: object) => ({ op: 'songs', songs: { fn: 'record', rows: [r], chName: 'C', now: 'n' } });
    expect(isClaimsOp(rec(row))).toBe(true);
    expect(isClaimsOp(rec({ song: 'S', videoId: 'v' }))).toBe(true); // missing fields: the reducers read '' (|| '')
    expect(isClaimsOp(rec({ ...row, videoId: '__proto__' }))).toBe(false);
    expect(isClaimsOp(rec({ song: 'S' }))).toBe(false); // no videoId
    expect(isClaimsOp(rec({ ...row, artists: 5 }))).toBe(false);
    for (const id of ['constructor', 'toString', 'hasOwnProperty', '__defineGetter__']) { // any name Object.prototype has (re-review)
      expect(isClaimsOp(rec({ ...row, videoId: id }))).toBe(false);
      expect(isClaimsOp({ op: 'songs', songs: { fn: 'trimmed', song: 'S', videoId: id } })).toBe(false);
    }
    expect(isClaimsOp({ op: 'songs', songs: { fn: 'delete', key: '__proto__' } })).toBe(false);
    expect(isClaimsOp({ op: 'set', key: 'cfg' })).toBe(true); // undefined went missing in JSON: a removal (review m1)
  });
});

describe('Rename keys', () => {
  it('takes merges on the history and the run, run items on the run, and only sets on the pattern set', async () => {
    const { isClaimsOp } = await import('../lib/claims/ops');
    expect(isClaimsOp({ op: 'merge', key: 'renameHistory:UCabc', entries: { v1: { from: 'a', to: 'b', at: 'x' } } })).toBe(true);
    expect(isClaimsOp({ op: 'merge', key: 'renameRun:UCabc', entries: { active: false } })).toBe(true);
    expect(isClaimsOp({ op: 'runItem', key: 'renameRun:UCabc', by: 'videoId', id: 'v1', state: 'renamed', msg: '' })).toBe(true);
    expect(isClaimsOp({ op: 'set', key: 'renameSet:UCabc', value: { lines: [], rev: 1, rolls: {} } })).toBe(true);
    expect(isClaimsOp({ op: 'merge', key: 'renameSet:UCabc', entries: { rev: 2 } })).toBe(false);
  });
});
