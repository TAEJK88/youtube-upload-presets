// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as C from '../lib/claims/claims';
import { renameApply, renameList } from '../lib/studio/rename';

// The channel read and the run are claims.ts's (tests/claims-youtubei, tests/rename-run).
vi.mock('../lib/claims/claims', async (orig) => ({ ...(await orig<typeof import('../lib/claims/claims')>()), listForRename: vi.fn(), startRenameRun: vi.fn(async () => '') }));
const reads = vi.mocked(C.listForRename);
const start = vi.mocked(C.startRenameRun);
const rows = [{ videoId: 'aaaaaaaaaaa', title: 'Mix A', views: 10, at: 1, artists: [], track1: '', trackcount: '' }];

beforeEach(() => {
  reads.mockReset().mockResolvedValue(rows);
  start.mockReset().mockResolvedValue('');
});

describe('rename:list', () => {
  it("answers the channel's rows and the variables' settings", async () => {
    const r = await renameList();
    expect(r).toMatchObject({ rows });
    expect('env' in r && typeof r.env.year).toBe('string');
  });
  it('a failed read is an error, never an empty list', async () => {
    reads.mockRejectedValueOnce(new Error('network'));
    expect(await renameList()).toEqual({ error: "Couldn't read the channel's videos, try again" });
    reads.mockResolvedValueOnce(null);
    expect(await renameList()).toEqual({ error: "Couldn't read the channel's videos, try again" });
  });
});

describe('rename:apply', () => {
  const it1 = { videoId: 'aaaaaaaaaaa', from: 'Mix A', to: 'New A' };
  it('starts the run with exactly the items given', async () => {
    expect(await renameApply({ items: [it1] })).toEqual({ started: 1 });
    expect(start).toHaveBeenCalledWith([it1], false);
  });
  it('passes restore through', async () => {
    await renameApply({ items: [it1], restore: true });
    expect(start).toHaveBeenCalledWith([it1], true);
  });
  it('a refusal from the run is the answer', async () => {
    start.mockResolvedValueOnce('Another job is still running');
    expect(await renameApply({ items: [it1] })).toEqual({ error: 'Another job is still running' });
  });
  const bad: [string, unknown][] = [
    ['no items', { items: [] }],
    ['not a list', { items: 'x' }],
    ['duplicate ids', { items: [it1, it1] }],
    ['an id that is not text', { items: [{ ...it1, videoId: 5 }] }],
    ['a title that is not text', { items: [{ ...it1, from: null }] }],
    ['an empty new title', { items: [{ ...it1, to: '  ' }] }],
    ['a new title over 100', { items: [{ ...it1, to: 'x'.repeat(101) }] }],
    ['< or >', { items: [{ ...it1, to: 'a <b>' }] }],
    ['pattern syntax left in', { items: [{ ...it1, to: 'a {b|c}' }] }],
    ['too many', { items: Array.from({ length: 20001 }, (_, i) => ({ ...it1, videoId: `v${i}` })) }],
  ];
  it.each(bad)('refuses %s, nothing started', async (_, d) => {
    expect(await renameApply(d)).toEqual({ error: 'Malformed rename request' });
    expect(start).not.toHaveBeenCalled();
  });

  it('a restore may give back an old title holding { or }', async () => {
    const back = { videoId: 'aaaaaaaaaaa', from: 'New A', to: 'Old {Type Beat}' };
    expect(await renameApply({ items: [back], restore: true })).toEqual({ started: 1 });
    expect(start).toHaveBeenCalledWith([back], true);
  });
  it('spaces in a new title are tidied the way Studio keeps them', async () => {
    await renameApply({ items: [{ ...it1, to: '  New   A ' }] });
    expect(start).toHaveBeenCalledWith([{ ...it1, to: 'New A' }], false);
  });
});
