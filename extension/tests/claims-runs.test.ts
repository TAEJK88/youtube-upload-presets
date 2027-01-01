// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClaimsOp } from '../lib/claims/ops';
import { noAcceptRun, type AcceptRun } from '../lib/accept-run';
import type { AcceptQueue } from '../lib/invite-keys';
import { createClaimsPage } from '../lib/claims/page';
import { load, useMemoryClaims } from '../lib/claims/store';
import type { ClaimsState } from '../lib/claims/types';
import { setYoutubei } from '../lib/claims/youtubei';
import { refreshCfg, resetCfg } from '../lib/studio/channel';
import { save as saveState, settings } from '../lib/studio/state';
import { heldAcquire } from '../lib/studio/userscript-here';

vi.mock('../lib/studio/automation', async (orig) => ({
  ...(await orig<typeof import('../lib/studio/automation')>()),
  sleep: async () => {},
  waitFor: async (fn: () => unknown) => fn() || null,
}));
import * as C from '../lib/claims/claims';
import * as Q from '../lib/studio/queue-runner';

const CH = 'UCaaaaaaaaaaaaaaaaaaaaaa';
const ops: ClaimsOp[] = [];
const ui = { show: vi.fn(), status: vi.fn(), log: vi.fn(), toast: vi.fn() };
const NOT_IN_SCAN = 'The chosen videos are not in the latest scan — scan again and try again';
const noLock = { acquire: async () => false, release: vi.fn(), worker: async () => true, holds: async () => false };
beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  ops.length = 0;
  Q.queue.splice(0);
  C.setClaimsUi(ui);
  resetCfg();
  await refreshCfg(async () => ({ CHANNEL_ID: CH, INNERTUBE_CONTEXT: {} }));
  C.setClaimsLock({ acquire: async () => true, release: vi.fn(), worker: async () => true, holds: async () => false });
  await C.initClaimsLock();
});
afterEach(() => { C.setClaimsUi(null); setYoutubei(null); vi.restoreAllMocks(); });

describe('ads run', () => {
  beforeEach(() => useMemoryClaims({ [`adsScan:${CH}`]: { date: '', total: 2, rows: [{ videoId: 'a', video: 'A' }, { videoId: 'b', video: 'B' }] } }, async (op) => void ops.push(op)));

  it('starts from the stored scan; a video already on is recorded as such', async () => {
    C.setClaimsLock(noLock); // the run's own step waits: adsOne is called here
    C.adsFromPanel(['a']);
    expect(load<{ items: unknown[] }>(`adsRun:${CH}`, null as never).items).toEqual([{ videoId: 'a', video: 'A', state: 'pending', msg: '' }]);
    setYoutubei(async () => ({ videos: [{ videoId: 'a', monetization: { adMonetization: { userSetMonetization: 'X_ON' } } }] }));
    await C.adsOne({ videoId: 'a', video: 'A', state: 'pending', msg: '' });
    expect(ops).toContainEqual(expect.objectContaining({ op: 'merge', key: `adsResults:${CH}`, entries: { a: expect.objectContaining({ state: 'on', msg: 'Already on' }) } }));
    expect(ops).toContainEqual({ op: 'runItem', key: `adsRun:${CH}`, by: 'videoId', id: 'a', state: 'on', msg: 'Already on', onlyActive: false });
  });

  it('a failed upload left in the queue does not hold the ads run back', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    vi.stubGlobal('location', { pathname: '/channel/x/videos', href: '' });
    Q.queue.push({ id: 'q', status: 'error' } as Q.QueueItem);
    C.adsFromPanel(['a']); // starts the run and its first step
    await vi.waitFor(() => expect(location.href).toBe('/video/a/monetization')); // went to the next video's page
    await vi.advanceTimersByTimeAsync(15_000); // the step frees itself if the page didn't change (5389)
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('waits for the upload queue before changing pages', async () => {
    history.replaceState(null, '', '/channel/x/videos');
    Q.queue.push({ id: 'q', status: 'pending' } as Q.QueueItem);
    C.adsFromPanel(['a']); // starts the run and its first step
    await vi.waitFor(() => expect(C.computeStatus().stepDetail ?? C.adsStage.detail).toBe('⏸ Waiting for the upload queue to finish (page change needed) — upload or remove the videos still waiting in the queue'));
    expect(location.pathname).toBe('/channel/x/videos');
  });

  // Safety I2: the lock is one for all Studio tabs. A run that only waits must not keep the upload
  // queue (or a copyright job on another channel) from starting in another tab.
  it('a run that waits for the upload queue gives the job back, and takes it again when the queue is clear', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
    vi.stubGlobal('location', { pathname: '/channel/x/videos', href: '' });
    const acquire = vi.fn(async () => true);
    const release = vi.fn();
    C.setClaimsLock({ worker: async () => true, acquire, release, holds: async () => false });
    await C.initClaimsLock();
    Q.queue.push({ id: 'q', status: 'pending' } as Q.QueueItem); // waiting, not started
    C.adsFromPanel(['a']);
    for (let i = 0; i < 40; i++) { C.claimsTick(); await vi.advanceTimersByTimeAsync(800); }
    expect(C.adsStage.detail).toBe('⏸ Waiting for the upload queue to finish (page change needed) — upload or remove the videos still waiting in the queue');
    expect(acquire).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
    expect(location.href).toBe('');
    Q.queue.splice(0);
    for (let i = 0; i < 5; i++) { C.claimsTick(); await vi.advanceTimersByTimeAsync(800); }
    expect(acquire).toHaveBeenCalledTimes(2);
    expect(location.href).toBe('/video/a/monetization');
    await vi.advanceTimersByTimeAsync(15_000);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('a Stop that lands while the ads step waits for the lock: no page change', async () => {
    vi.stubGlobal('location', { pathname: '/channel/x/videos', href: '' });
    let grant!: (v: boolean) => void;
    C.setClaimsLock({ acquire: () => new Promise<boolean>((r) => { grant = r; }), release: vi.fn(), worker: async () => true, holds: async () => false });
    C.adsFromPanel(['a']);
    C.stopAll();
    expect(load<{ active: boolean }>(`adsRun:${CH}`, null as never).active).toBe(false);
    expect(ops).toContainEqual({ op: 'merge', key: `adsRun:${CH}`, entries: { active: false } });
    grant(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(location.href).toBe('');
    vi.unstubAllGlobals();
  });

  it('claims:ads with anything but a list of ids does nothing', () => {
    C.setClaimsLock(noLock);
    for (const bad of ['a', 42, null, [1]]) C.adsFromPanel(bad);
    expect(load(`adsRun:${CH}`, null)).toBe(null);
  });

  it('claims:ads with no chosen video in the stored scan (replaced since, or another channel): says so, no run', () => {
    C.setClaimsLock(noLock);
    ui.log.mockClear();
    C.adsFromPanel(['zz']);
    expect(ui.log.mock.calls).toEqual([[NOT_IN_SCAN, 'warn']]);
    expect(load(`adsRun:${CH}`, null)).toBe(null);
    ui.log.mockClear();
    C.adsFromPanel(['a']); // one that is: no such line
    expect(ui.log).not.toHaveBeenCalledWith(NOT_IN_SCAN, 'warn');
  });
  // THAIB-1 review: the panel's Ads list stays open while its run goes on, and startAdsRun only
  // checks the other jobs. A second "Turn on ads" must not start the run over.
  it('a second pick while the run goes on is refused: the run keeps its items and its start', () => {
    C.setClaimsLock(noLock); // the run's own step waits
    C.adsFromPanel(['a']);
    const first = load(`adsRun:${CH}`, null);
    ui.toast.mockClear();
    C.adsFromPanel(['a', 'b']);
    const MSG = 'Previous ads batch is still running — wait for it to finish or press Stop first';
    expect(load(`adsRun:${CH}`, null)).toEqual(first);
    expect(ui.toast).toHaveBeenCalledWith(MSG);
    expect(ui.log).toHaveBeenCalledWith(MSG, 'warn');
    C.stopAll();
    C.adsFromPanel(['b']); // once it ended, a new one starts
    expect(load<{ items: { videoId: string }[] }>(`adsRun:${CH}`, null as never).items.map((i) => i.videoId)).toEqual(['b']);
  });
});

describe('Collab run', () => {
  beforeEach(() => useMemoryClaims({ [`collabScan:${CH}`]: { date: '', total: 1, rows: [{ videoId: 'v', video: 'V' }] }, [`collabLinks:${CH}`]: { '@me2': 'https://www.youtube.com/x' } }, async (op) => void ops.push(op)));

  // chainAcceptInvites (5576–5592): the channels this browser knows are in the state store
  // (its in-memory store in tests); @me2 is ours, on another channel id.
  const finish = () => {
    C.setClaimsLock(noLock); // the run's own step waits: the result is set here
    C.collabFromPanel({ videoIds: ['v'], handles: ['@me2'] });
    C.setCollabResult({ videoId: 'v', video: 'V', state: 'pending', msg: '' }, 'done', 'ok');
    C.stopCollabRun();
  };
  beforeEach(() => saveState('channels', [{ id: 'UCother', name: 'Me 2', avatar: '', handle: '@me2' }]));

  // The round itself (switches, visits, the way back) is tests/accept-run.test.ts; here: what it is given.
  const round = (over: Partial<AcceptRun> = {}) => {
    const start = vi.fn<AcceptRun['start']>();
    const r = { ...noAcceptRun, stop: vi.fn(() => false), ...over, start };
    C.setAcceptRun(r);
    settings.autoAcceptInvite = true;
    return r;
  };
  afterEach(() => C.setAcceptRun(null));
  const ID = (n: string) => `UC${n}00000000000000000`.slice(0, 24);
  const linkTo = (id: string) => `https://studio.youtube.com/channel/${id}/collaboration/${CH}`;

  it('ends by accepting on every invited channel that is yours, in the order they were picked', () => {
    const r = round();
    const [one, two, old] = [ID('one'), ID('two'), ID('old')];
    useMemoryClaims({
      [`collabScan:${CH}`]: { date: '', total: 2, rows: [{ videoId: 'v', video: 'V' }, { videoId: 'w', video: 'W' }] },
      [`collabLinks:${CH}`]: { '@old': linkTo(old), '@two': linkTo(two), '@stranger': linkTo(ID('str')), '@One': linkTo(one) },
    }, async (op) => void ops.push(op));
    // @one is known by its channel id only: no @handle stored yet
    saveState('channels', [{ id: old, name: 'Old', avatar: '', handle: '@old' }, { id: two, name: 'Two', avatar: '', handle: '@two' }, { id: one, name: 'One', avatar: '', handle: '' }, { id: CH, name: 'Home', avatar: '', handle: '@home' }]);
    C.setClaimsLock(noLock);
    C.collabFromPanel({ videoIds: ['v', 'w'], handles: ['@one', '@stranger', '@two'] });
    C.setCollabResult({ videoId: 'v', video: 'V', state: 'pending', msg: '' }, 'done', 'Invited @one, @stranger, @two');
    C.setCollabResult({ videoId: 'w', video: 'W', state: 'pending', msg: '' }, 'done', 'Invited @one · Already added @two');
    C.stopCollabRun();
    expect(r.start).toHaveBeenCalledTimes(1);
    expect(r.start.mock.calls[0]!.slice(0, 2)).toEqual([[
      { handle: '@one', name: 'One', channel: one, link: linkTo(one), videoIds: ['v', 'w'] },
      { handle: '@two', name: 'Two', channel: two, link: linkTo(two), videoIds: ['v'] },
    ], CH]);
    expect(r.start.mock.calls[0]![2]).toMatchObject({ handle: '@home' });
  });

  it('no round with auto-accept off, with only other people\'s channels, or when Stop ends the run', () => {
    const r = round();
    settings.autoAcceptInvite = false;
    finish();
    settings.autoAcceptInvite = true;
    saveState('channels', []);
    finish();
    saveState('channels', [{ id: 'UCother', name: 'Me 2', avatar: '', handle: '@me2' }]);
    C.setClaimsLock(noLock);
    C.collabFromPanel({ videoIds: ['v'], handles: ['@me2'] });
    C.setCollabResult({ videoId: 'v', video: 'V', state: 'pending', msg: '' }, 'done', 'Invited @me2');
    C.stopAll();
    expect(r.start).not.toHaveBeenCalled();
    expect(r.stop).toHaveBeenCalled();
    finish();
    expect(r.start).toHaveBeenCalledTimes(1);
  });

  it('while a round is on: its card shows, and no other job starts', () => {
    const q: AcceptQueue = {
      token: 't', started: 1, at: 1, beat: 1, active: true, returning: false, away: true, from: CH, home: { handle: '@home', name: 'Home' },
      items: [{ handle: '@a', name: 'A', channel: ID('a'), link: '', videoIds: [], state: 'done' }, { handle: '@b', name: 'B', channel: ID('b'), link: '', videoIds: [], state: 'accepting' }],
    };
    round({ current: () => q });
    expect(C.computeStatus()).toMatchObject({ kind: 'busy', title: 'Accepting invites: channel 2 of 2', detail: '🤝 @a accepted\n⏳ @b accepting…', progress: 0.5 });
    expect(C.claimsState().busyRun).toBe(true);
    C.setClaimsLock(noLock);
    C.collabFromPanel({ videoIds: ['v'], handles: ['@me2'] });
    expect(load(`collabRun:${CH}`, null)).toBe(null);
    expect(ui.toast).toHaveBeenCalledWith('Still accepting the previous invites — wait for it to finish or press Stop first');
  });

  it('the round leaves this channel only when no video waits or uploads, and never under another tab\'s upload', async () => {
    const from = (ch: string) => round({ current: () => ({ from: ch, items: [] }) as unknown as AcceptQueue });
    from(CH);
    C.setClaimsLock({ worker: async () => true, acquire: async () => true, release: vi.fn(), holds: async () => false });
    expect(await C.acceptDeps.mayLeave()).toBe(true);
    Q.queue.push({ id: 'q', status: 'pending' } as Q.QueueItem);
    expect(await C.acceptDeps.mayLeave()).toBe(false);
    from(ID('else')); // on an invited channel: its own waiting list does not hold the round
    expect(await C.acceptDeps.mayLeave()).toBe(true);
    Q.setOtherTabRuns(true);
    expect(await C.acceptDeps.mayLeave()).toBe(false);
    Q.setOtherTabRuns(false);
  });

  it('claims:acceptInvites switches to the requested channel (or opens directly when already on it)', () => {
    const sw = vi.fn();
    C.setChannelSwitcher(sw);
    const targetId = 'UCtarget00000000000000';
    const link = `https://studio.youtube.com/channel/${targetId}/collaboration/${CH}`;
    useMemoryClaims({ [`collabLinks:${CH}`]: { '@target': link } }, async (op) => void ops.push(op));
    saveState('channels', [{ id: targetId, name: 'Target Channel', avatar: '', handle: '' }]);
    C.acceptInvitesFromPanel('@target');
    expect(sw).toHaveBeenCalledWith({ handle: '@target', name: 'Target Channel' }, link);
  });

  it('a refused lock: the Collab step waits and says why', async () => {
    C.setClaimsLock(noLock);
    C.collabFromPanel({ videoIds: ['v'], handles: ['@me2'] });
    await vi.waitFor(() => expect(C.collabStage.detail).toBe('⏸ Waiting for another Studio tab to finish (page change needed)'));
  });

  it('waits for the upload queue before changing pages, and says what ends the wait', async () => {
    vi.stubGlobal('location', { pathname: '/channel/x/videos', href: '' });
    C.setClaimsLock({ worker: async () => true, acquire: async () => true, release: vi.fn(), holds: async () => false });
    Q.queue.push({ id: 'q', status: 'pending' } as Q.QueueItem);
    C.collabFromPanel({ videoIds: ['v'], handles: ['@me2'] });
    await vi.waitFor(() => expect(C.collabStage.detail).toBe('⏸ Waiting for the upload queue to finish (page change needed) — upload or remove the videos still waiting in the queue'));
    expect(location.href).toBe('');
    C.stopCollabRun();
    vi.unstubAllGlobals();
  });

  it('claims:collab: only the chosen videos; no handles, a non-list or a handle that is not one: no run', () => {
    C.setClaimsLock(noLock);
    useMemoryClaims({ [`collabScan:${CH}`]: { date: '', total: 2, rows: [{ videoId: 'v', video: 'V' }, { videoId: 'w', video: 'W' }] } }, async (op) => void ops.push(op));
    C.collabFromPanel({ videoIds: ['w'], handles: [] });
    C.collabFromPanel({ videoIds: 'w', handles: ['@a'] });
    C.collabFromPanel({ videoIds: ['w'], handles: '@a' });
    C.collabFromPanel(null);
    // the panel sends parseHandles() output: one @name each, no spaces or commas, a sane length
    for (const bad of ['a', '@a b', '@a,@b', '@', '', '@' + 'x'.repeat(100)]) C.collabFromPanel({ videoIds: ['w'], handles: ['@ok', bad] });
    expect(load(`collabRun:${CH}`, null)).toBe(null);
    ui.log.mockClear();
    C.collabFromPanel({ videoIds: ['zz'], handles: ['@a'] }); // not in the stored scan: said, no run
    expect(ui.log.mock.calls).toEqual([[NOT_IN_SCAN, 'warn']]);
    expect(load(`collabRun:${CH}`, null)).toBe(null);
    C.collabFromPanel({ videoIds: ['w'], handles: ['@a', '@ไทย.b_c-d'] });
    expect(load<{ items: { videoId: string }[]; handles: string[] }>(`collabRun:${CH}`, null as never)).toMatchObject({ handles: ['@a', '@ไทย.b_c-d'], items: [{ videoId: 'w' }] });
    expect(load<{ items: unknown[] }>(`collabRun:${CH}`, null as never).items).toHaveLength(1);
    C.stopAll();
    expect(ops).toContainEqual({ op: 'merge', key: `collabRun:${CH}`, entries: { active: false } });
    expect(load<{ active: boolean }>(`collabRun:${CH}`, null as never).active).toBe(false);
  });
  // THAIB-1 review: the same for Collab; startCollabRun checks trim and ads, never its own run.
  it('a second Invite while the invites go on is refused: the run keeps its handles and items', () => {
    C.setClaimsLock(noLock);
    C.collabFromPanel({ videoIds: ['v'], handles: ['@me2'] });
    const first = load(`collabRun:${CH}`, null);
    ui.toast.mockClear();
    C.collabFromPanel({ videoIds: ['v'], handles: ['@other'] });
    const MSG = 'Previous invites are still running — wait for them to finish or press Stop first';
    expect(load(`collabRun:${CH}`, null)).toEqual(first);
    expect(ui.toast).toHaveBeenCalledWith(MSG);
    expect(ui.log).toHaveBeenCalledWith(MSG, 'warn');
  });
});

// Call 7: while the Tampermonkey userscript is in the page the tab's `acquire` refuses without
// asking the background (userscript-here heldAcquire). What must go on all the same: a scan and
// its status, and Stop. `holds` answers yes: this tab held the lock when the page loaded.
describe('while the Tampermonkey userscript is in the page', () => {
  const ask = vi.fn(async () => true);
  const release = vi.fn();
  beforeEach(async () => {
    ask.mockClear();
    release.mockClear();
    vi.stubGlobal('location', { pathname: '/channel/x/videos', href: '' });
    document.body.innerHTML = '<div id="ytp-root"></div>';
    C.setClaimsLock({ worker: async () => true, acquire: heldAcquire(ask, undefined, () => {}, release), release, holds: async () => true });
  });
  afterEach(() => { document.body.innerHTML = ''; vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('a scan still ends, and the panel is told', async () => {
    useMemoryClaims({}, async (op) => void ops.push(op));
    await refreshCfg(async () => ({ CHANNEL_ID: CH, INNERTUBE_CONTEXT: { client: {} } }));
    await C.initClaimsLock();
    setYoutubei(async (path) => (path === 'creator/list_creator_videos'
      ? { videos: [{ videoId: 'v1', title: 'Mix', privacy: 'VIDEO_PRIVACY_PUBLIC', lengthSeconds: '600', copyrightSummary: { activeThirdPartyClaimsCount: '1' } }] }
      : path === 'creator/list_creator_received_claims'
        ? { receivedClaims: [{ claimId: 'c1', type: 'CLAIM_TYPE_AUDIO', status: 'RECEIVED_CLAIM_STATUS_ACTIVE', asset: { metadata: { soundRecording: { title: 'Song', artists: ['A'] } } }, nontakedownClaimActions: { options: ['NON_TAKEDOWN_CLAIM_OPTION_TRIM'] } }] }
        : { matches: { claimMatches: [{ videoSegment: { startMillis: '60000', endMillis: '90000' } }] } }));
    const send = vi.fn(async (..._: unknown[]) => undefined);
    const page = createClaimsPage({ send: send as never, toast: () => {}, refreshCfg: async () => {} });
    C.setClaimsUi(page.ui);
    await page.scan('claims');
    await vi.waitFor(() => { page.tick(); expect(C.computeStatus()).toMatchObject({ title: 'Scan complete' }); });
    const states = send.mock.calls.filter(([t]) => t === 'claims:state').map(([, s]) => s as ClaimsState);
    expect(states.at(-1)!.status).toMatchObject({ title: 'Scan complete', detail: '1 claims in 1 of 1 videos' });
    expect(send).toHaveBeenCalledWith('claims:show', 'claims');
    expect(load<{ rows: unknown[] }>(`claimScan:${CH}`, null as never).rows).toHaveLength(1);
    expect(ask).not.toHaveBeenCalled(); // a scan changes no page: it never asks for the lock
    page.dispose();
  });

  // R1: the lock this tab held is given back at the first refusal, so no other tab waits for it.
  it('an active trim run waits at its first page change, gives the lock back once, and Stop still ends it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    useMemoryClaims({
      [`trimRun:${CH}`]: { active: true, mode: 'auto', started: 's1', items: [{ key: 'v1:c1', videoId: 'v1', claimId: 'c1', song: 'S', video: 'Mix', state: 'pending', msg: '' }] },
      [`followUp:${CH}`]: { v1: { video: 'Mix', pending: [{ key: 'v1:c2', claimId: 'c2', song: 'S2', tries: 0 }], lastClaimId: 'c1', lastSavedAt: 0 } },
    }, async (op) => void ops.push(op));
    await C.initClaimsLock();
    for (let i = 0; i < 20; i++) { C.claimsTick(); await vi.advanceTimersByTimeAsync(800); }
    // the card names the userscript, not another tab (review 3)
    expect(C.trimStage.detail).toBe('⏸ The Tampermonkey script is still on in this tab — turn it off in Tampermonkey, then reload this tab. Uploads, trims and Auto-pilot wait until then');
    expect(C.claimsState().status).toMatchObject({ stepDetail: C.trimStage.detail });
    expect(ask).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledTimes(1);
    expect(location.href).toBe('');
    expect(load<{ active: boolean }>(`trimRun:${CH}`, null as never).active).toBe(true); // waits; not ended, not failed
    ui.log.mockClear();
    C.stopAll();
    expect(load<{ active: boolean }>(`trimRun:${CH}`, null as never).active).toBe(false);
    expect(ui.log).toHaveBeenCalledWith('You stopped it: Trimmed 0 · Not done 1', 'ok');
    expect(ui.log).toHaveBeenCalledWith('Cancelled 1 queued follow-up trims', 'warn');
    expect(load(`followUp:${CH}`, null)).toEqual({});
    for (let i = 0; i < 5; i++) { C.claimsTick(); await vi.advanceTimersByTimeAsync(800); }
    expect(release).toHaveBeenCalledTimes(1);
    expect(location.href).toBe('');
  });
});

// The follow-up trims of a video with several claims (5742–5820): one claim at a time, the next
// one only after YouTube has finished the last. This decides when an irreversible trim starts.
describe('follow-ups', () => {
  const NOW = Date.UTC(2026, 9, 10);
  const lines: string[] = [];
  const cl = (claimId: string, title: string, options = ['NON_TAKEDOWN_CLAIM_OPTION_TRIM']) => ({ claimId, status: 'RECEIVED_CLAIM_STATUS_ACTIVE', asset: { metadata: { title } }, nontakedownClaimActions: { options } });
  const fu = (over = {}) => ({ v1: { video: 'Mix', pending: [{ key: 'v1:c2', claimId: 'c2', song: 'S2', tries: 0 }, { key: 'v1:c3', claimId: 'c3', song: 'S3', tries: 0 }], lastClaimId: 'c1', lastSavedAt: NOW - 3600e3, ...over } });
  const item = (c: string) => ({ key: 'v1:' + c, videoId: 'v1', claimId: c, song: 'S', video: 'Mix', state: 'pending', msg: '' });
  const stored = () => load<Record<string, { pending: { claimId: string; tries: number }[]; lastClaimId: string | null; lastSavedAt: number }>>(`followUp:${CH}`, {});
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    lines.length = 0;
    C.setClaimsUi({ show() {}, status() {}, toast() {}, log: (m, t) => void lines.push(`${t}:${m}`) });
    C.setClaimsLock(noLock); // a run that starts here takes no step
  });
  afterEach(() => vi.useRealTimers());

  it('the previous trim is still processing (its claim is still active, under 48 h): waits', async () => {
    useMemoryClaims({ [`followUp:${CH}`]: fu() }, async (op) => void ops.push(op));
    setYoutubei(async () => ({ receivedClaims: [cl('c1', 'S1'), cl('c2', 'S2'), cl('c3', 'S3')] }));
    await C.fuCheck();
    expect(load(`trimRun:${CH}`, null)).toBe(null);
    expect(lines.some((l) => l.includes('previous trim still processing (1.0 h) — 2 claims waiting'))).toBe(true);
    expect(C.fuNext).toBe(NOW + 10 * 60e3); // the next check, followUpMinutes on
  });

  it('the previous claim is gone: the next claim with the Trim option starts a follow-up run; a released one is dropped as gone', async () => {
    useMemoryClaims({ [`followUp:${CH}`]: fu() }, async (op) => void ops.push(op));
    setYoutubei(async () => ({ receivedClaims: [cl('c3', 'S3')] })); // c1 processed, c2 released
    await C.fuCheck();
    const run = load<{ mode: string; items: { key: string; state: string }[] }>(`trimRun:${CH}`, null as never);
    expect(run.mode).toBe('auto');
    expect(run.items).toMatchObject([{ key: 'v1:c3', state: 'pending' }]); // pending, not "later": this is the follow-up
    expect(ops).toContainEqual(expect.objectContaining({ op: 'merge', key: `trimResults:${CH}`, entries: { 'v1:c2': expect.objectContaining({ state: 'gone', msg: 'Released' }) } }));
    expect(stored().v1!.pending.map((p) => p.claimId)).toEqual(['c3']);
  });

  it('no Trim option yet: waits; after 48 h it goes on though the last claim is still there', async () => {
    useMemoryClaims({ [`followUp:${CH}`]: fu() }, async (op) => void ops.push(op));
    setYoutubei(async () => ({ receivedClaims: [cl('c2', 'S2', []), cl('c3', 'S3', [])] }));
    await C.fuCheck();
    expect(load(`trimRun:${CH}`, null)).toBe(null);
    expect(lines.some((l) => l.includes('no Trim option yet'))).toBe(true);
    useMemoryClaims({ [`followUp:${CH}`]: fu({ lastSavedAt: NOW - 49 * 3600e3 }) }, async (op) => void ops.push(op));
    setYoutubei(async () => ({ receivedClaims: [cl('c1', 'S1'), cl('c2', 'S2', []), cl('c3', 'S3')] }));
    await C.fuCheck();
    expect(load<{ items: { key: string }[] }>(`trimRun:${CH}`, null as never).items.map((i) => i.key)).toEqual(['v1:c3']); // the one that can be trimmed
  });

  it('not during a trim run; a video that cannot be read is left for the next check', async () => {
    useMemoryClaims({ [`followUp:${CH}`]: fu(), [`trimRun:${CH}`]: { active: true, started: 'x', items: [] } }, async (op) => void ops.push(op));
    const api = vi.fn(async (): Promise<unknown> => ({ receivedClaims: [] }));
    setYoutubei(api);
    await C.fuCheck();
    expect(api).not.toHaveBeenCalled();
    useMemoryClaims({ [`followUp:${CH}`]: fu() }, async (op) => void ops.push(op));
    api.mockRejectedValue(new Error('timed out'));
    await C.fuCheck();
    expect(stored().v1!.pending).toHaveLength(2);
    expect(lines.some((l) => l === 'warn:Failed to check video Mix: timed out')).toBe(true);
  });

  // audit 1: Stop while a check waits on YouTube; its copy of the list must not come back and start trims
  it('Stop during a check: the cleared list stays cleared and no trim starts', async () => {
    useMemoryClaims({ [`followUp:${CH}`]: fu() }, async (op) => void ops.push(op));
    let answer: (v: unknown) => void = () => {};
    setYoutubei(() => new Promise((res) => { answer = res; }));
    const check = C.fuCheck();
    C.stopAll();
    answer({ receivedClaims: [cl('c3', 'S3')] }); // would start a follow-up run
    await check;
    expect(load(`trimRun:${CH}`, null)).toBe(null);
    expect(stored()).toEqual({});
  });

  it('Stop during a check whose last call fails: the cleared list stays cleared and no trim starts', async () => {
    const v2 = { video: 'Two', pending: [{ key: 'v2:c9', claimId: 'c9', song: 'S9', tries: 0 }], lastClaimId: null, lastSavedAt: 0 };
    useMemoryClaims({ [`followUp:${CH}`]: { ...fu(), v2 } }, async (op) => void ops.push(op));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    setYoutubei(async (_path, body) => {
      if ((body as { videoId?: string })?.videoId === 'v1') return { receivedClaims: [cl('c3', 'S3')] }; // ready to trim
      C.stopAll();
      throw new Error('timed out');
    });
    await C.fuCheck();
    expect(load(`trimRun:${CH}`, null)).toBe(null);
    expect(stored()).toEqual({});
  });

  it('a queued claim is added once, and found by video and claim', () => {
    useMemoryClaims({}, async (op) => void ops.push(op));
    C.fuAdd(item('c2'));
    C.fuAdd(item('c2'));
    C.fuAdd(item('c3'));
    expect(stored().v1).toMatchObject({ video: 'Mix', lastClaimId: null, lastSavedAt: 0 });
    expect(stored().v1!.pending.map((p) => p.claimId)).toEqual(['c2', 'c3']);
    expect([C.fuHas('v1', 'c2'), C.fuHas('v1', 'zz'), C.fuHas('v9', 'c2')]).toEqual([true, false, false]);
    expect(C.fuCount()).toBe(2);
  });

  it('results: a saved trim is what the next check waits for; three failures drop a claim; skipped and gone drop it; the last one ends the wait', () => {
    useMemoryClaims({ [`followUp:${CH}`]: fu() }, async (op) => void ops.push(op));
    C.setResult(item('c2'), 'later'); // still queued: nothing changes
    expect(stored().v1!.pending).toHaveLength(2);
    C.setResult(item('c2'), 'failed', 'x');
    C.setResult(item('c2'), 'failed', 'x');
    expect(stored().v1!.pending[0]).toMatchObject({ claimId: 'c2', tries: 2 });
    C.setResult(item('c2'), 'failed', 'x');
    expect(stored().v1!.pending.map((p) => p.claimId)).toEqual(['c3']);
    expect(stored().v1!.lastClaimId).toBe('c1'); // a failure is not a trim
    useMemoryClaims({ [`followUp:${CH}`]: fu({ lastSavedAt: 0 }) }, async (op) => void ops.push(op));
    C.setResult(item('c2'), 'saved', '0:10–0:20');
    expect(stored().v1).toMatchObject({ lastClaimId: 'c2', lastSavedAt: NOW });
    expect(stored().v1!.pending.map((p) => p.claimId)).toEqual(['c3']);
    expect(ops).toContainEqual({ op: 'songs', songs: { fn: 'trimmed', song: 'S', videoId: 'v1' } });
    C.setResult(item('c3'), 'skipped');
    expect(stored()).toEqual({}); // nothing left for the video
    useMemoryClaims({ [`followUp:${CH}`]: fu() }, async (op) => void ops.push(op));
    C.setResult(item('c3'), 'gone');
    expect(stored().v1!.pending.map((p) => p.claimId)).toEqual(['c2']);
  });
});

describe('an invited channel accepts its own waiting invites', () => {
  const X = 'UCxxxxxxxxxxxxxxxxxxxxxx';
  const link = `https://studio.youtube.com/channel/${CH}/collaboration/${X}`;
  const AT = '2027-01-01T10:00:00.000Z';
  const goTo = (path: string) => (window as unknown as { happyDOM: { setURL(u: string): void } }).happyDOM.setURL('https://studio.youtube.com' + path);
  const PAGE = `https://studio.youtube.com/channel/${CH}/videos`;
  let now = Date.parse(AT);
  const round = (over: Partial<AcceptRun> = {}) => {
    const visit = vi.fn<AcceptRun['visit']>(() => true);
    C.setAcceptRun({ ...noAcceptRun, visit, ...over });
    return visit;
  };
  beforeEach(() => {
    now += 60_000; // past what the last test kept
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    goTo(`/channel/${CH}/videos`);
    settings.collabAutoAccept = true;
    settings.autoAcceptInvite = true;
    saveState('channels', [{ id: X, name: 'Mix', avatar: '', handle: '@mix' }]);
    useMemoryClaims({
      [`collabLinks:${X}`]: { '@me': link },
      [`collabResults:${X}`]: { v: { state: 'done', msg: 'Invited @me', date: AT }, w: { state: 'done', msg: 'Invited @me', date: AT } },
    });
  });
  afterEach(() => { C.setAcceptRun(null); settings.collabAutoAccept = false; goTo('/'); });
  const item = { handle: '@mix', name: '@mix', channel: CH, inviter: X, link, videoIds: ['v', 'w'] };

  it('starts by itself on a quiet page, and comes back to it', () => {
    const visit = round();
    C.claimsTick();
    expect(visit).toHaveBeenCalledTimes(1);
    expect(visit.mock.calls[0]!.slice(0, 2)).toEqual([[item], CH]);
    expect(visit.mock.calls[0]![3]).toBe(PAGE);
  });
  it('tells the panel what waits', () => {
    round();
    expect(C.claimsState().invited).toEqual([{ inviter: X, name: '@mix', videos: 2 }]);
    now += 60_000;
    round({ accepted: () => ({ [CH]: { [X]: { videos: { v: 1, w: 1 } } } }) });
    expect(C.claimsState().invited).toEqual([]);
  });
  it('not with the switch or Settings\' auto-accept off, nor while a video is edited', () => {
    const visit = round();
    settings.collabAutoAccept = false;
    C.claimsTick();
    settings.collabAutoAccept = true;
    settings.autoAcceptInvite = false;
    C.claimsTick();
    settings.autoAcceptInvite = true;
    goTo('/video/abc/edit');
    C.claimsTick();
    expect(visit).not.toHaveBeenCalled();
  });
  it('a batch is tried once; a video invited after that try is a new batch', () => {
    const visit = round({ tried: () => Date.parse(AT) + 1 });
    C.claimsTick();
    expect(visit).not.toHaveBeenCalled();
    const again = round({ tried: () => Date.parse(AT) - 1 });
    C.claimsTick();
    expect(again).toHaveBeenCalledTimes(1);
  });
  it('waits for the upload queue and for a running round', () => {
    const visit = round();
    Q.queue.push({ status: 'pending' } as never);
    C.claimsTick();
    Q.queue.splice(0);
    const busy = round({ current: () => ({ items: [], home: {} }) as unknown as AcceptQueue });
    C.claimsTick();
    expect(visit).not.toHaveBeenCalled();
    expect(busy).not.toHaveBeenCalled();
  });
  it('"Accept now" goes with the switch off, after a try, and from an invite page back to the channel', () => {
    settings.collabAutoAccept = false;
    const visit = round({ tried: () => now });
    goTo(`/channel/${CH}/videos/upload?d=acd&v=v&inviterChannelId=${X}`);
    C.acceptWaitingFromPanel();
    expect(visit).toHaveBeenCalledWith([item], CH, expect.any(String), `https://studio.youtube.com/channel/${CH}`, true);
  });
  it('"Accept now" says why it does not go', () => {
    const visit = round();
    settings.autoAcceptInvite = false;
    C.acceptWaitingFromPanel();
    expect(ui.log).toHaveBeenLastCalledWith('Turn on "Auto-accept channel permission invites" in Settings first', 'warn');
    settings.autoAcceptInvite = true;
    Q.queue.push({ status: 'pending' } as never);
    C.acceptWaitingFromPanel();
    Q.queue.splice(0);
    expect(ui.log).toHaveBeenLastCalledWith('Upload queue is running — wait for it before accepting the invites', 'warn');
    expect(visit).not.toHaveBeenCalled();
  });
});
