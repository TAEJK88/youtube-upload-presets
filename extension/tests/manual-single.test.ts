import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultSettings } from '../lib/settings';
import { fillDetails } from '../lib/studio/automation';
import { applyToOpenDialog, dialogMeta, installManualFill, notePick } from '../lib/studio/manual-fill';
import { setPageUi, type PageUi } from '../lib/studio/page-ui';
import { counters, settings } from '../lib/studio/state';
// @ts-expect-error -- untyped test helper shared with the ported DOM tests
import { El, makeDocument } from './fake-dom.mjs';

// Each file's length, as the probe would read it (0 = unreadable), or a read still going on.
const durations = vi.hoisted(() => ({} as Record<string, number | Promise<number>>));
vi.mock('../lib/studio/video-duration', () => ({ videoDuration: async (f: File) => durations[f.name] ?? 0 }));
vi.mock('../lib/studio/automation', async (orig) => ({
  ...(await orig<typeof import('../lib/studio/automation')>()),
  uploadDialogOpen: vi.fn(() => false),
  detailsOpen: vi.fn(() => true),
  getDetailsHost: vi.fn(() => ({})),
  getTitleBox: vi.fn(() => ({ textContent: 'slow song' })),
  fillDetails: vi.fn(async () => true),
}));

const MIN = 60;
const SINGLE_KEYS = ['singleAuto', 'singleMaxMin', 'singleTags', 'singleVisibility', 'singleTemplates', 'singleTemplateId'] as const;
const video = (name: string, seconds: number) => {
  durations[name] = seconds;
  return new File(['x'], name, { type: 'video/mp4' });
};

const ui = {
  item() {}, run() {}, queue() {}, schedule() {}, presetPreview() {}, toast() {}, openDrawer() {}, notifyDone() {},
  setTitleMark() {}, confirmStart: async () => false,
} satisfies PageUi;

beforeEach(() => {
  vi.mocked(fillDetails).mockClear();
  setPageUi(ui);
  vi.stubGlobal('document', makeDocument());
  vi.stubGlobal('location', { pathname: '/channel/UCabcdefghijklmn/videos' });
  for (const k of Object.keys(durations)) delete durations[k];
  const d = defaultSettings();
  for (const k of SINGLE_KEYS) (settings as unknown as Record<string, unknown>)[k] = d[k];
  settings.producer = 'BLXD';
  settings.singleVisibility = 'UNLISTED';
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// YouTube's own dialog, one file at a time (Settings → Single-file upload).
describe('single track in YouTube\'s single-file dialog', () => {
  it('a file under 20 minutes is filled in as a single track', async () => {
    notePick(video('midnight drive.mp4', 3 * MIN));
    const r = await dialogMeta('midnight drive', 1);
    expect(r.single).toBe(true);
    expect(r.meta).toMatchObject({ title: 'Midnight Drive (Official Music)', visibility: 'UNLISTED' });
    expect(r.meta.description).toBe('Midnight Drive\n\nProd. by BLXD');
  });

  it('a file of 20 minutes or more gets the default preset, as before', async () => {
    notePick(video('Mix 1.mp4', 25 * MIN));
    const r = await dialogMeta('Mix 1', 1);
    expect(r.single).toBe(false);
    expect(r.meta.title).toContain('TrapSoul Mix');
  });

  it('a dialog whose title is not the picked file\'s name gets the preset (nothing known about its length)', async () => {
    notePick(video('song a.mp4', 3 * MIN));
    expect((await dialogMeta('another video', 1)).single).toBe(false);
  });

  it('with automatic detection off, a short file gets the preset', async () => {
    settings.singleAuto = false;
    notePick(video('short.mp4', 2 * MIN));
    expect((await dialogMeta('short', 1)).single).toBe(false);
  });

  it('fills the open dialog as a single track and takes no EP number', async () => {
    const before = counters.trapsoul ?? 0;
    notePick(video('slow song.mp4', 2 * MIN));
    await applyToOpenDialog();
    expect(fillDetails).toHaveBeenCalledWith({ title: 'Slow Song (Official Music)', description: 'Slow Song\n\nProd. by BLXD', tags: [] });
    expect(counters.trapsoul ?? 0).toBe(before);
  });

  it('a dialog closed while its file\'s length is being read is not filled', async () => {
    vi.useFakeTimers();
    let done!: (n: number) => void;
    durations['slow song.mp4'] = new Promise<number>((resolve) => { done = resolve; });
    notePick(new File(['x'], 'slow song.mp4', { type: 'video/mp4' }));
    const dispose = installManualFill();
    const filling = applyToOpenDialog();
    await vi.advanceTimersByTimeAsync(1000); // the poll finds the dialog closed and drops its session
    done(2 * MIN);
    await filling;
    expect(fillDetails).not.toHaveBeenCalled();
    dispose();
  });

  it('notes the one file picked in the dialog, not files outside it or several at once', async () => {
    const dispose = installManualFill();
    const doc = document as unknown as InstanceType<typeof El>;
    const dialog = new El('ytcp-uploads-dialog');
    doc.body.append(dialog);
    const pickIn = (parent: InstanceType<typeof El>, files: File[]) => {
      const input = new El('input');
      Object.assign(input, { type: 'file', files });
      parent.append(input);
      input.dispatchEvent({ type: 'change', bubbles: true });
    };
    pickIn(doc.body, [video('outside.mp4', 60)]);
    expect((await dialogMeta('outside', 1)).single).toBe(false);
    pickIn(dialog, [video('one.mp4', 60), video('two.mp4', 60)]);
    expect((await dialogMeta('one', 1)).single).toBe(false);
    pickIn(dialog, [video('lofi tape.mp4', 90)]);
    expect((await dialogMeta('lofi tape', 1)).meta.title).toBe('Lofi Tape (Official Music)');
    dispose();
  });
});
