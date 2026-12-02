import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { QueueState } from '../lib/messages';
import { defaultSettings, type Settings } from '../lib/settings';
import { setPageUi, type PageUi } from '../lib/studio/page-ui';
import { editQueue } from '../lib/studio/queue-edit';
import * as Q from '../lib/studio/queue-runner';
import { forgetClaimed, queueView } from '../lib/studio/queue-view';
import { counters, save, settings } from '../lib/studio/state';
// @ts-expect-error -- untyped test helper shared with the ported DOM tests
import { makeDocument } from './fake-dom.mjs';

// Each file's length, as the probe would read it (0 = unreadable).
const durations = vi.hoisted(() => ({} as Record<string, number>));
vi.mock('../lib/studio/video-duration', () => ({ videoDuration: async (f: File) => durations[f.name] ?? 0 }));

const MIN = 60;
const ui = {
  item() {}, run() {}, queue() {}, schedule() {}, presetPreview() {}, toast() {}, openDrawer() {}, notifyDone() {},
  setTitleMark() {}, confirmStart: async () => false,
} satisfies PageUi;
const item = (name: string, extra: Partial<Q.QueueItem> = {}): Q.QueueItem => ({
  id: name, src: 'bridge', file: { name, size: 1, type: '' }, presetId: 'trapsoul', n: 0, title: '',
  titleEdited: false, status: 'pending', msg: '', txt: '', txtName: '', thumb: null, duration: 0, ...extra,
});
let n = 0;
const qfile = (name: string) => Object.assign(new File(['x'], name), { qid: `id-${++n}`, src: 'bridge' as const });
const state = { running: false, stopping: false, prog: null, rev: 1 } as unknown as QueueState;
const SINGLE_KEYS = ['singleAuto', 'singleMaxMin', 'singleTags', 'singleVisibility', 'singleTemplates', 'singleTemplateId'] as const;
const TRACKLIST = '00:00 A - B\n03:00 C - D\n06:00 E - F';

beforeEach(() => {
  vi.stubGlobal('document', Object.assign(makeDocument(), { getElementById: () => null }));
  vi.stubGlobal('location', { pathname: '/channel/UCabcdefghijklmn/videos' });
  setPageUi(ui);
  Q.queue.splice(0);
  for (const k of Object.keys(counters)) delete counters[k];
  for (const k of Object.keys(durations)) delete durations[k];
  save('uploads', []);
  save('queueMemo', {});
  const d = defaultSettings();
  for (const k of SINGLE_KEYS) (settings as unknown as Record<string, unknown>)[k] = d[k];
  settings.producer = 'BLXD';
  settings.schedule = { on: false, start: '', every: 1, unit: 'day' };
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  forgetClaimed();
});
const set = (patch: Partial<Settings>) => Object.assign(settings, patch);

describe('single tracks in the queue', () => {
  it('a video under 20 minutes is titled from its file name in title case, and takes no preset number', () => {
    Q.queue.push(item('midnight drive.mp4', { duration: 3 * MIN }), item('Mix 1.mp4', { duration: 60 * MIN }));
    Q.assignNumbers();
    expect(Q.queue[0]!.title).toBe('Midnight Drive (Official Music)');
    expect(Q.queue[1]!.n).toBe(1);
    expect(Q.queue[1]!.title).toContain('TrapSoul Mix');
  });

  it('a video of 20 minutes or more, or of unknown length, stays on its preset', () => {
    Q.queue.push(item('long one.mp4', { duration: 20 * MIN }), item('unknown.mp4', { duration: 0 }));
    Q.assignNumbers();
    expect(Q.queue.map((i) => i.title.includes('TrapSoul Mix'))).toEqual([true, true]);
  });

  it('becomes a single track once its length is read', async () => {
    durations['slow jam.mp4'] = 200;
    await Q.addFiles([qfile('slow jam.mp4')]);
    await new Promise((r) => setTimeout(r, 0));
    expect(Q.queue[0]!.title).toBe('Slow Jam (Official Music)');
  });

  it('the card switch overrides the length either way; null goes back to automatic', async () => {
    Q.queue.push(item('long.mp4', { duration: 60 * MIN }), item('short.mp4', { duration: 2 * MIN }));
    await editQueue({ op: 'single', id: 'long.mp4', single: true });
    await editQueue({ op: 'single', id: 'short.mp4', single: false });
    expect(Q.queue[0]).toMatchObject({ single: true, title: 'Long (Official Music)' });
    expect(Q.queue[1]!.title).toContain('TrapSoul Mix');
    await editQueue({ op: 'single', id: 'short.mp4', single: null });
    expect(Q.queue[1]!.single).toBeUndefined();
    expect(Q.queue[1]!.title).toBe('Short (Official Music)');
  });

  it('a single track can pick another description template; an unknown one is refused', async () => {
    set({ singleTemplates: [{ id: 'a', label: 'A', description: 'A {name}' }, { id: 'b', label: 'B', description: 'B {name}' }], singleTemplateId: 'a' });
    Q.queue.push(item('song.mp4', { duration: 2 * MIN }));
    await editQueue({ op: 'template', id: 'song.mp4', templateId: 'b' });
    expect(Q.queue[0]!.templateId).toBe('b');
    expect(Q.itemMeta(Q.queue[0]!).description).toBe('B Song');
    await editQueue({ op: 'template', id: 'song.mp4', templateId: 'zzz' });
    expect(Q.queue[0]!.templateId).toBe('b');
  });

  it('uploads with the single-track description, tags and visibility, and without the .txt', () => {
    set({ singleTags: ['{name}', 'beat'], singleVisibility: 'UNLISTED', singleTemplates: [{ id: 'a', label: 'A', description: '{name} by {producer}' }], singleTemplateId: 'a' });
    const single = item('midnight drive.mp4', { duration: 3 * MIN, txt: TRACKLIST });
    const mix = item('Mix 1.mp4', { duration: 60 * MIN, txt: TRACKLIST });
    expect(Q.itemMeta(single)).toEqual({ title: 'Midnight Drive (Official Music)', description: 'Midnight Drive by BLXD', tags: ['Midnight Drive', 'beat'], visibility: 'UNLISTED' });
    const m = Q.itemMeta(mix);
    expect(m.visibility).toBe('PRIVATE');
    expect(m.description).toContain('00:00 A - B');
  });

  it('the queue view runs no tracklist, chapter or claimed-song check on a single track', () => {
    Q.queue.push(item('song.mp4', { duration: 2 * MIN, txt: '00:00 only one line' }));
    const [v] = queueView(state).items;
    expect(v).toMatchObject({ single: true, singleAuto: true, tracklist: null, claimed: [], fixChanges: [], usesArtists: false });
  });

  it('the start summary leaves single tracks out of the .txt and tracklist warnings, and shows their visibility', async () => {
    set({ singleVisibility: 'UNLISTED' });
    Q.queue.push(item('song.mp4', { duration: 2 * MIN, txt: '00:00 only one line' }));
    const s = await Q.startSummary();
    if ('error' in s) throw new Error(s.error);
    expect(s).toMatchObject({ noTxt: 0, badTl: [], vis: 'UNLISTED' });
  });

  it('no start summary while a length that could make a video a single track is still being read', async () => {
    Q.queue.push(item('song.mp4', { durState: 'loading' }));
    const s = await Q.startSummary();
    expect(s).toEqual({ error: 'Still reading the video lengths — wait a moment, then click Start again' });
    Q.queue[0]!.single = false; // set on the card: the length no longer matters
    expect('error' in (await Q.startSummary())).toBe(false);
    delete Q.queue[0]!.single;
    set({ singleAuto: false });
    expect('error' in (await Q.startSummary())).toBe(false);
  });

  it('a change to the single-track visibility after the summary refuses the start', () => {
    Q.queue.push(item('song.mp4', { duration: 2 * MIN }));
    const before = Q.startSig();
    set({ singleVisibility: 'PUBLIC' });
    expect(Q.startSig()).not.toBe(before);
  });

  it('remembers the card switch and template for a file added again', () => {
    vi.useFakeTimers();
    Q.queue.push(item('song.mp4', { duration: 60 * MIN, single: true, templateId: 'b' }));
    Q.saveMemo();
    vi.advanceTimersByTime(700);
    const again = item('song.mp4');
    Q.restoreMemo([again]);
    expect(again).toMatchObject({ single: true, templateId: 'b' });
  });
});
