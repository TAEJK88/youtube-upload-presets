import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as messages from '../lib/messages';
import { setPageUi, type PageUi } from '../lib/studio/page-ui';
import { setBridge } from '../lib/studio/queue-files';
import { endPause } from '../lib/studio/queue-pause';
import * as Q from '../lib/studio/queue-runner';
import { SEL } from '../lib/studio/sel';
import { save, settings } from '../lib/studio/state';
import { fakeBridge } from './bridge-fake';
// @ts-expect-error -- untyped test helper shared with the ported DOM tests
import { El, makeDocument } from './fake-dom.mjs';

// A video the run saves while Studio is still uploading its file (2026-12-10: the cards said Done,
// a reload cut six uploads). Through runQueue() with Studio faked as in queue-limits.test.ts.
const CH = 'UCabcdefghijklmn';
const studio = vi.hoisted(() => ({
  open: false,
  progress: '', // what the dialog says about the upload when Save is pressed
  fill: (async () => {}) as (name: string) => Promise<void>,
  current: '',
  closes: true, // does Studio's dialog close when the run asks it to
  link: true, // does the dialog show the video's link (its id)
}));
// The 11-character video id the dialog's link shows for a file.
const idOf = (name: string) => ('v' + name.replace(/\W/g, '') + '0000000000').slice(0, 11);
vi.mock('../lib/studio/video-duration', () => ({ videoDuration: async () => 0 }));
vi.mock('../lib/studio/page-toast', () => ({ pageToast: vi.fn() }));
vi.mock('../lib/studio/queue-store', () => ({ persistQueue: vi.fn() }));
vi.mock('../lib/studio/schedule', () => ({ setSchedule: async () => '' }));
vi.mock('../lib/studio/automation', async (orig) => ({
  ...(await orig<typeof import('../lib/studio/automation')>()),
  sleep: async () => {},
  waitFor: async (fn: () => unknown) => fn() || null,
  isVisible: (el: unknown) => !!el,
  detailsOpen: () => studio.open,
  uploadDialogOpen: () => studio.open,
  getTitleBox: () => ({ textContent: 'from Studio' }),
  fillDetails: async () => (await studio.fill(studio.current), true),
  getDialog: () => ({
    querySelector: (s: string) =>
      s === SEL.doneButton
        ? { hasAttribute: () => false, querySelector: () => ({ disabled: false, getAttribute: () => null, click: () => { studio.open = false; } }) }
        : s === SEL.videoLink && studio.link && studio.current ? { href: 'https://youtu.be/' + idOf(studio.current) }
        : null,
  }),
}));
vi.mock('../lib/studio/upload-dialog', async (orig) => ({
  ...(await orig<typeof import('../lib/studio/upload-dialog')>()),
  openFilePicker: async () => ({ input: {} }),
  injectUploadFile: async (_i: unknown, f: File) => ((studio.current = f.name), (studio.open = true), true),
  closeStudioUploadDialog: () => {},
  goToVisibility: async () => true,
  ackNoticeDialogs: () => false,
  closeAfterDialogs: () => {},
  dialogError: () => '',
  uploadProgressText: () => studio.progress,
}));
vi.mock('../lib/studio/draft-retry', async (orig) => ({
  ...(await orig<typeof import('../lib/studio/draft-retry')>()),
  closeUploadDialog: async () => { if (studio.closes) studio.open = false; return studio.closes; },
}));

const toasts: string[] = [];
const notes: { title: string; text: string }[] = [];
const recorder: PageUi = {
  item: () => {}, run: () => {}, queue: () => {}, schedule: () => {}, presetPreview: () => {},
  toast: (msg) => void toasts.push(msg),
  openDrawer: () => {},
  notifyDone: (title, text) => void notes.push({ title, text }),
  setTitleMark: () => {},
  confirmStart: async () => true,
};

let n = 0;
const qfile = (name: string) => Object.assign(new File(['x'], name), { qid: `bg-${++n}`, src: 'bridge' as const });
const named = async (id: string) => new File(['x'], Q.queue.find((i) => i.id === id)?.file.name ?? id);
// Studio's upload monitor (lib/studio/bg-uploads.ts V1) in the faked page.
function monitor(rows: [string, string][]) {
  const el = (tag: string, cls = '', text = '') => { const e = new El(tag); if (cls) e.setAttribute('class', cls); e.text = text; return e; };
  const list = el('ul');
  for (const [name, status] of rows) list.append(el('li', 'row').append(el('span', 'progress-title', name), el('span', 'progress-status-text', status)));
  (document as unknown as { body: InstanceType<typeof El> }).body.append(el('ytcp-multi-progress-monitor').append(list));
}

let was: { batch: number; confirmStart: boolean; autoSave: boolean };
beforeEach(() => {
  vi.stubGlobal('document', Object.assign(makeDocument(), { hasFocus: () => true, title: 'Channel content' }));
  vi.stubGlobal('location', { pathname: `/channel/${CH}/videos` });
  vi.spyOn(messages, 'sendMessage').mockResolvedValue(undefined);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  setPageUi(recorder);
  setBridge(fakeBridge(named));
  Q.queue.splice(0);
  toasts.length = 0;
  notes.length = 0;
  Object.assign(studio, { open: false, progress: '', fill: async () => {}, current: '', closes: true, link: true });
  Q.sentFiles.clear();
  was = { batch: settings.batch, confirmStart: settings.confirmStart, autoSave: settings.autoSave };
  Object.assign(settings, { batch: 0, confirmStart: false, autoSave: true });
  save('uploads', []);
  endPause();
});
afterEach(() => {
  Object.assign(settings, was);
  setBridge(null);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a video saved while Studio still uploads its file', () => {
  it('ends done with its upload still going, sent from this page', async () => {
    await Q.addFiles([qfile('A.mp4')]);
    studio.progress = 'Uploading 40% ... 8 minutes left';
    await Q.runQueue();
    expect(Q.queue[0]!.status).toBe('done');
    expect(Q.queue[0]!.videoId).toBe(idOf('A.mp4'));
    expect(Q.queue[0]!.bgUpload).toBe('going');
    expect(Q.sentFiles.has(Q.queue[0]!.id)).toBe(true);
  });

  it("is plain done when the dialog showed no video id (nothing could follow it)", async () => {
    await Q.addFiles([qfile('A.mp4')]);
    studio.progress = 'Uploading 40%';
    studio.link = false;
    await Q.runQueue();
    expect(Q.queue[0]!.status).toBe('done');
    expect(Q.queue[0]!.bgUpload).toBeUndefined();
  });

  it('has nothing going when its dialog said the upload was complete at Save', async () => {
    await Q.addFiles([qfile('A.mp4')]);
    studio.progress = 'Upload complete ... Processing will begin shortly';
    await Q.runQueue();
    expect(Q.queue[0]!.status).toBe('done');
    expect(Q.queue[0]!.bgUpload).toBeUndefined();
  });

  it('counts as going when nothing could be read at Save (the watch finds out)', async () => {
    await Q.addFiles([qfile('A.mp4')]);
    studio.progress = '';
    await Q.runQueue();
    expect(Q.queue[0]!.bgUpload).toBe('going');
  });
});

describe('what the run says about uploads still going in this tab', () => {
  it('the end of the run says how many, and not to close or reload the tab', async () => {
    await Q.addFiles([qfile('A.mp4'), qfile('B.mp4')]);
    studio.progress = 'Uploading 40%';
    monitor([['A.mp4', '100% uploaded'], ['B.mp4', '40% uploaded']]);
    await Q.runQueue();
    expect(toasts.at(-1)).toContain("1 still uploading in this tab — don't close or reload it until they finish");
    expect(notes.at(-1)!.text).toContain('1 still uploading in this tab');
  });

  it('says nothing more when this tab sends nothing', async () => {
    await Q.addFiles([qfile('A.mp4')]);
    studio.progress = 'Upload complete';
    await Q.runQueue();
    expect(toasts.at(-1)).not.toContain('still uploading');
  });

  it('a dialog that will not close tells not to reload while uploads go on', async () => {
    await Q.addFiles([qfile('A.mp4'), qfile('B.mp4')]);
    studio.progress = 'Uploading 40%';
    studio.fill = async (name) => { if (name === 'B.mp4') { studio.closes = false; throw new Error('boom'); } };
    monitor([['A.mp4', '40% uploaded']]);
    await Q.runQueue();
    expect(Q.queue.map((i) => i.status)).toEqual(['done', 'error']);
    const stuck = toasts.find((t) => t.startsWith('⛔'))!;
    expect(stuck).toContain("Studio's upload dialog could not be closed");
    expect(stuck).toContain("1 still uploading in this tab — don't close or reload it until they finish");
  });
});
