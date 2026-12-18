// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyOp, type ClaimsOp } from '../lib/claims/ops';
import { load, useMemoryClaims } from '../lib/claims/store';
import type { RenameHistory, Run } from '../lib/claims/types';
import { setYoutubei } from '../lib/claims/youtubei';
import { refreshCfg, resetCfg } from '../lib/studio/channel';
import { renameOnEditPage } from '../lib/studio/rename-page';
import { unsavedChanges } from '../lib/studio/reschedule-page';

vi.mock('../lib/studio/automation', async (orig) => ({
  ...(await orig<typeof import('../lib/studio/automation')>()),
  sleep: async () => {},
  waitFor: async (fn: () => unknown) => fn() || null,
}));
// The title box's typing is the page module's (tests/rename-page.test.ts); here the run around it.
vi.mock('../lib/studio/rename-page', () => ({ renameOnEditPage: vi.fn() }));
vi.mock('../lib/studio/reschedule-page', async (orig) => ({ ...(await orig<typeof import('../lib/studio/reschedule-page')>()), unsavedChanges: vi.fn(() => false) }));
import * as C from '../lib/claims/claims';
import * as Q from '../lib/studio/queue-runner';

const CH = 'UCaaaaaaaaaaaaaaaaaaaaaa';
const ops: ClaimsOp[] = [];
const page = vi.mocked(renameOnEditPage);
const ui = { show: vi.fn(), status: vi.fn(), log: vi.fn(), toast: vi.fn() };
const run = () => load<Run | null>(`renameRun:${CH}`, null);
const history = () => load<RenameHistory>(`renameHistory:${CH}`, {});
const items = () => run()!.items.map((i) => [i.videoId, i.state, i.msg]);
// Studio's titles (get_creator_videos, as titleOf reads them). A Save on a video's page changes it
// there, as Studio would; `kept: false` makes Studio not keep it.
let onChannel: Record<string, string> = {};
const studio = () => setYoutubei(async (_p: string, body: Record<string, unknown>) => ({
  videos: ((body.videoIds as string[]) || []).filter((id) => id in onChannel).map((videoId) => ({ videoId, title: onChannel[videoId] })),
}));
const saves = (kept = true) => page.mockImplementation(async (_from: string, to: string) => {
  const id = (location.pathname.match(/\/video\/([\w-]{11})\//) || [])[1]!;
  if (kept) onChannel = { ...onChannel, [id]: to };
  return { error: '', dirty: false };
});
const go = (path: string) => vi.stubGlobal('location', { pathname: path, href: '' });
const lock = { acquire: async () => true, release: vi.fn(), worker: async () => true, holds: async () => false };
// The run started from the Content list: its own first step opens the first video's page; then
// the step that opened it frees itself (15 s), and each test drives the next steps itself.
async function started(list = two, restore = false) {
  go('/channel/x/videos');
  expect(await C.startRenameRun(list, restore)).toBe('');
  await vi.waitFor(() => expect(location.href).toBe(`/video/${list[0]!.videoId}/edit`));
  await vi.advanceTimersByTimeAsync(15_000);
}

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  // setTimeout too: a step that opened a page frees itself 15 s later (afterEach runs that out)
  vi.useFakeTimers({ now: Date.UTC(2026, 9, 29, 3), toFake: ['Date', 'setTimeout'] });
  ops.length = 0;
  Q.queue.splice(0);
  Q.setOtherTabRuns(false);
  page.mockReset();
  saves();
  onChannel = { aaaaaaaaaaa: 'Mix A', bbbbbbbbbbb: 'Mix B' };
  studio();
  C.setClaimsUi(ui);
  ui.log.mockClear();
  resetCfg();
  await refreshCfg(async () => ({ CHANNEL_ID: CH, INNERTUBE_CONTEXT: {} }));
  useMemoryClaims({}, async (op) => void ops.push(op));
  C.setClaimsLock(lock);
  await C.initClaimsLock();
});
afterEach(async () => {
  await vi.advanceTimersByTimeAsync(15_000);
  C.stopAll();
  C.setClaimsUi(null);
  setYoutubei(null);
  Q.setClaims(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const two = [{ videoId: 'aaaaaaaaaaa', from: 'Mix A', to: 'New A' }, { videoId: 'bbbbbbbbbbb', from: 'Mix B', to: 'New B' }];

describe('Rename run (the title box, one video at a time)', () => {
  it('stores the run with each title, then opens the first video\'s edit page', async () => {
    go('/channel/x/videos');
    expect(await C.startRenameRun(two)).toBe('');
    expect(run()).toMatchObject({ active: true, restore: false, items: [
      { videoId: 'aaaaaaaaaaa', video: 'Mix A', state: 'pending', msg: '', from: 'Mix A', to: 'New A' },
      { videoId: 'bbbbbbbbbbb', video: 'Mix B', state: 'pending', msg: '', from: 'Mix B', to: 'New B' },
    ] });
    await vi.waitFor(() => expect(location.href).toBe('/video/aaaaaaaaaaa/edit'));
    expect(page).not.toHaveBeenCalled();
  });

  it('on the page: renames, checks with Studio, records the old title, and goes on', async () => {
    await started();
    go('/video/aaaaaaaaaaa/edit');
    await C.renameStep();
    expect(page).toHaveBeenCalledWith('Mix A', 'New A', expect.any(Function), expect.any(Function));
    expect(items()).toEqual([['aaaaaaaaaaa', 'renamed', ''], ['bbbbbbbbbbb', 'pending', '']]);
    expect(history().aaaaaaaaaaa).toMatchObject({ from: 'Mix A', to: 'New A' });
    await C.renameStep();
    expect(location.href).toBe('/video/bbbbbbbbbbb/edit');
  });

  it('renaming a video again keeps the title it had before the first rename', async () => {
    useMemoryClaims({ [`renameHistory:${CH}`]: { aaaaaaaaaaa: { from: 'First', to: 'Mix A', at: 'x' } } }, async (op) => void ops.push(op));
    await started();
    go('/video/aaaaaaaaaaa/edit');
    await C.renameStep();
    expect(history().aaaaaaaaaaa).toMatchObject({ from: 'First', to: 'New A' });
  });

  it('a page that already has the new title is renamed, with a note', async () => {
    await started();
    page.mockResolvedValueOnce({ error: '', dirty: false, already: true });
    go('/video/aaaaaaaaaaa/edit');
    await C.renameStep();
    expect(items()[0]).toEqual(['aaaaaaaaaaa', 'renamed', 'Already has this title']);
  });

  it('a title changed in Studio is skipped with the reason, and the run goes on', async () => {
    await started();
    page.mockResolvedValueOnce({ error: '', dirty: false, skipped: 'Changed in Studio' });
    go('/video/aaaaaaaaaaa/edit');
    await C.renameStep();
    expect(items()[0]).toEqual(['aaaaaaaaaaa', 'skipped', 'Changed in Studio']);
    expect(history().aaaaaaaaaaa).toBeUndefined();
    await C.renameStep();
    expect(location.href).toBe('/video/bbbbbbbbbbb/edit');
  });

  it('a change left unsaved ends the run, and no other page is opened', async () => {
    await started();
    page.mockResolvedValueOnce({ error: 'Clicked Save but it did not save', dirty: true });
    go('/video/aaaaaaaaaaa/edit');
    await C.renameStep();
    expect(items()[0]).toEqual(['aaaaaaaaaaa', 'failed', 'Clicked Save but it did not save — Mix A has unsaved changes in Studio, check it there']);
    expect(run()!.active).toBe(false);
    await C.renameStep();
    expect(location.href).toBe('');
  });

  it('Stop after typing (the page holds the change): failed, the run ends, no other page', async () => {
    await started();
    page.mockImplementationOnce(async (_f, _t, _s, stillOn) => { C.stopAll(); expect(stillOn()).toBe(false); return { error: 'Stopped', dirty: true }; });
    go('/video/aaaaaaaaaaa/edit');
    await C.renameStep();
    expect(items()[0]![1]).toBe('failed');
    expect(run()!.active).toBe(false);
    expect(location.href).toBe('');
  });

  it("a Save that Studio did not keep is a failure, not a rename", async () => {
    await started();
    saves(false);
    go('/video/aaaaaaaaaaa/edit');
    await C.renameStep();
    expect(items()[0]).toEqual(['aaaaaaaaaaa', 'failed', "Saved, but Studio doesn't show the new title"]);
    expect(history().aaaaaaaaaaa).toBeUndefined();
  });

  it('a restore run puts the old title back and drops the history entry', async () => {
    useMemoryClaims({ [`renameHistory:${CH}`]: { aaaaaaaaaaa: { from: 'Mix A', to: 'New A', at: 'x' } } }, async (op) => void ops.push(op));
    onChannel = { aaaaaaaaaaa: 'New A' };
    await started([{ videoId: 'aaaaaaaaaaa', from: 'New A', to: 'Mix A' }], true);
    go('/video/aaaaaaaaaaa/edit');
    await C.renameStep();
    expect(items()[0]).toEqual(['aaaaaaaaaaa', 'renamed', '']);
    expect(history().aaaaaaaaaaa).toBeUndefined();
  });

  it('a restore skipped because the title changed again keeps the history entry', async () => {
    useMemoryClaims({ [`renameHistory:${CH}`]: { aaaaaaaaaaa: { from: 'Mix A', to: 'New A', at: 'x' } } }, async (op) => void ops.push(op));
    await started([{ videoId: 'aaaaaaaaaaa', from: 'New A', to: 'Mix A' }], true);
    page.mockResolvedValueOnce({ error: '', dirty: false, skipped: 'Changed in Studio' });
    go('/video/aaaaaaaaaaa/edit');
    await C.renameStep();
    expect(history().aaaaaaaaaaa).toMatchObject({ from: 'Mix A', to: 'New A' });
  });

  it('refused while another job runs', async () => {
    go('/channel/x/videos');
    expect(await C.startRescheduleRun([{ videoId: 'ccccccccccc', video: 'C', at: Date.UTC(2027, 2, 2) }])).toBe('');
    expect(await C.startRenameRun(two)).toBe('Another job is still running — wait for it or press Stop first');
  });

  it('Stop ends the run', async () => {
    await started();
    C.stopAll();
    expect(run()!.active).toBe(false);
  });
});
