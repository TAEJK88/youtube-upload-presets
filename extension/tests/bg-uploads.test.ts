import { describe, expect, it, vi } from 'vitest';
import { createBgWatch, goingHere, MAX_HANDS, monitorPcts, RESUMED_MS, resumeInput, studioHasFile, type BgDeps } from '../lib/studio/bg-uploads';
import type { QueueItem } from '../lib/studio/queue-runner';
// @ts-expect-error -- untyped test helper shared with the ported DOM tests
import { El, makeDocument } from './fake-dom.mjs';

// Uploads Studio goes on with after a video's dialog closed (2026-12-10: six of them were cut by
// a reload while their cards said Done). The page shapes are the ones seen in the owner's Chrome
// that day, see lib/studio/bg-uploads.ts V1–V5.
type Node = InstanceType<typeof El>;
const el = (tag: string, attrs: Record<string, string> = {}, text = ''): Node => {
  const e = new El(tag) as Node;
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.text = text;
  return e;
};

// V1: ytcp-multi-progress-monitor > ul#progress-list > li.row > .progress-title / .progress-status-text
function monitor(rows: [string, string][]): Node {
  const list = el('ul', { id: 'progress-list' });
  for (const [name, status] of rows) {
    list.append(el('li', { class: 'row style-scope' }).append(
      el('span', { class: 'progress-title style-scope' }, name),
      el('span', { class: 'progress-status-text style-scope' }, status),
    ));
  }
  return el('ytcp-multi-progress-monitor').append(el('tp-yt-paper-dialog', { id: 'dialog' }).append(list));
}
// V2: a cut upload's row in the Content list, with its own file input. Its title is what the
// queue typed, so a row of an older upload of the same file shows another title.
const titleOf = (name: string) => `TrapSoul Mix | ${name.replace(/\.mp4$/, '')} - R&B Playlist 2027 (Full Mix)`;
function cutRow(name: string, title = titleOf(name)): { row: Node; input: Node } {
  const input = el('input', { type: 'file', name: 'Filedata', accept: '.mp4' });
  const row = el('ytcp-video-row').append(
    el('span', {}, title),
    el('span', {}, 'Upload interrupted'),
    el('span', {}, `Click "resume upload" and select ${name} to resume`),
    el('div').append(input),
  );
  return { row, input };
}
// V3: the same video while another tab uploads it: no input.
const goingRow = (pct: number) => el('ytcp-video-row').append(el('span', {}, `Video uploading ${pct}% uploaded`));

const vid = (name: string) => ('v' + name.replace(/\W/g, '') + '0000000000').slice(0, 11);
const item = (name: string, over: Partial<QueueItem> = {}): QueueItem => ({
  id: 'id-' + name, src: 'bridge', file: { name, size: 1, type: 'video/mp4' }, presetId: 'p', n: 1, title: 't', titleEdited: false,
  status: 'done', msg: 'saved', txt: '', txtName: '', thumb: null, duration: 0, videoId: vid(name), bgUpload: 'going', ...over,
});

describe('monitorPcts (V1)', () => {
  it("reads each file row of Studio's upload monitor", () => {
    const doc = makeDocument();
    doc.body.append(monitor([['blxd_992609.mp4', '100% uploaded'], ['blxd_920480.mp4', '46% uploaded']]));
    const p = monitorPcts(doc);
    expect(p.get('blxd_992609.mp4')).toBe(100);
    expect(p.get('blxd_920480.mp4')).toBe(46);
    expect(p.has('blxd_806561.mp4')).toBe(false);
  });
  it('keeps the lowest percent when a name is listed twice (an old 100% must not end a new upload)', () => {
    const doc = makeDocument();
    doc.body.append(monitor([['a.mp4', '100% uploaded'], ['a.mp4', '30% uploaded']]));
    expect(monitorPcts(doc).get('a.mp4')).toBe(30);
  });
  it('gives null for a row whose status has no percent', () => {
    const doc = makeDocument();
    doc.body.append(monitor([['a.mp4', 'Waiting…']]));
    expect(monitorPcts(doc).get('a.mp4')).toBeNull();
  });
  it('is empty without a monitor', () => {
    expect(monitorPcts(makeDocument()).size).toBe(0);
  });
});

describe('resumeInput (V2, V3)', () => {
  it('finds the file input of the row that asks for this file', () => {
    const doc = makeDocument();
    const a = cutRow('blxd_957336.mp4');
    const b = cutRow('blxd_992609.mp4');
    doc.body.append(a.row, b.row);
    expect(resumeInput(doc, 'blxd_992609.mp4', titleOf('blxd_992609.mp4'))).toBe(b.input);
  });
  it('ignores a row of another video that asks for the same file (an older upload: another title)', () => {
    const doc = makeDocument();
    doc.body.append(cutRow('a.mp4', 'TrapSoul Mix | an older upload').row);
    expect(resumeInput(doc, 'a.mp4', titleOf('a.mp4'))).toBeNull();
  });
  it('ignores a row whose file name only ends with this one', () => {
    const doc = makeDocument();
    doc.body.append(cutRow('a_blxd_9.mp4', titleOf('blxd_9.mp4')).row);
    expect(resumeInput(doc, 'blxd_9.mp4', titleOf('blxd_9.mp4'))).toBeNull();
  });
  it('ignores a row without a file input (another tab is uploading it)', () => {
    const doc = makeDocument();
    doc.body.append(goingRow(62));
    expect(resumeInput(doc, 'blxd_920480.mp4', titleOf('blxd_920480.mp4'))).toBeNull();
  });
  it('finds a name with spaces and brackets, and a title spaced differently', () => {
    const doc = makeDocument();
    const a = cutRow('my mix (v2) [final].mp4', 'My  Mix\n(v2)');
    doc.body.append(a.row);
    expect(resumeInput(doc, 'my mix (v2) [final].mp4', 'My Mix (v2)')).toBe(a.input);
  });
});

describe('studioHasFile (V5)', () => {
  it('is true once Studio knows the length or has processed it', () => {
    expect(studioHasFile({ videoId: 'x', status: 'VIDEO_STATUS_UPLOADED', lengthSeconds: 9052 })).toBe(true);
    expect(studioHasFile({ videoId: 'x', status: 'VIDEO_STATUS_PROCESSED', lengthSeconds: 0 })).toBe(true);
  });
  it('is false for an upload that is cut, going, or just finished and not processed yet', () => {
    expect(studioHasFile({ videoId: 'x', status: 'VIDEO_STATUS_UPLOADED', lengthSeconds: 0 })).toBe(false);
  });
  it('is false when Studio did not answer for the video', () => {
    expect(studioHasFile(undefined)).toBe(false);
  });
});

describe('goingHere', () => {
  it("counts the queue's uploads this page is still sending", () => {
    const doc = makeDocument();
    doc.body.append(monitor([['a.mp4', '100% uploaded'], ['b.mp4', '40% uploaded'], ['c.mp4', '10% uploaded']]));
    const items = [item('a.mp4'), item('b.mp4'), item('c.mp4', { bgUpload: undefined }), item('d.mp4')];
    expect(goingHere(doc, items)).toBe(1); // b; a is at 100%, c is not the queue's, d is not in this page
  });
});

function setup(over: Partial<BgDeps> = {}, start: QueueItem[] = [], sent: string[] = []) {
  const doc = makeDocument();
  let t = 0;
  let items = start;
  const changed = vi.fn();
  const handed: { input: unknown; file: File }[] = [];
  const sentHere = new Set(sent);
  let path = '/channel/UC1/videos/upload';
  const d: BgDeps = {
    doc,
    items: () => items,
    canWrite: () => true,
    canResume: () => true,
    changed,
    getFile: async (it) => new File(['x'], it.file.name),
    // As Studio (V4): the row stops asking, and the page goes to the video's details.
    hand: (input, file) => {
      handed.push({ input, file });
      (input as unknown as Node).remove();
      path = `/video/${items.find((i) => i.file.name === file.name)?.videoId}/edit`;
    },
    path: () => path,
    back: vi.fn(() => { path = '/channel/UC1/videos/upload'; }),
    toast: vi.fn(),
    titleOf: (it) => titleOf(it.file.name),
    sentHere: (id) => sentHere.has(id),
    markSent: (id) => void sentHere.add(id),
    now: () => t,
    waitFor: async (fn) => fn(),
    ...over,
  };
  const watch = createBgWatch(d);
  const later = (ms: number) => { t += ms; };
  const replace = (next: QueueItem[]) => { items = next; };
  return { doc, d, watch, changed, handed, later, sentHere, replace, now: () => t };
}

describe('createBgWatch: following uploads', () => {
  it("ends an upload this page sends when Studio's monitor shows it at 100%, so its files can go", async () => {
    const it1 = item('a.mp4');
    const { doc, watch, changed } = setup({}, [it1], [it1.id]);
    doc.body.append(monitor([['a.mp4', '100% uploaded']]));
    await watch.tick();
    expect(it1.bgUpload).toBeUndefined();
    expect(changed).toHaveBeenCalledWith(it1);
  });

  it('keeps an upload going below 100% and remembers its percent', async () => {
    const it1 = item('a.mp4');
    const { doc, watch, changed } = setup({}, [it1], [it1.id]);
    doc.body.append(monitor([['a.mp4', '46% uploaded']]));
    await watch.tick();
    expect(it1.bgUpload).toBe('going');
    expect(watch.pct(it1.id)).toBe(46);
    expect(changed).not.toHaveBeenCalled();
  });

  it("does not take the monitor's word for a file this page did not send (an older upload's 100%)", async () => {
    const it1 = item('a.mp4', { bgUpload: 'cut' });
    const { doc, watch } = setup({ canResume: () => false }, [it1]);
    doc.body.append(monitor([['a.mp4', '100% uploaded']]));
    await watch.tick();
    expect(it1.bgUpload).toBe('cut');
  });

  it('asks Studio about uploads this page does not show, at most once a minute, and ends the ones Studio has', async () => {
    const a = item('a.mp4');
    const b = item('b.mp4');
    const videoStates = vi.fn(async () => [
      { videoId: a.videoId!, status: 'VIDEO_STATUS_UPLOADED', lengthSeconds: 9052 },
      { videoId: b.videoId!, status: 'VIDEO_STATUS_UPLOADED', lengthSeconds: 0 },
    ]);
    const { watch, later } = setup({ videoStates }, [a, b]);
    await watch.tick();
    expect(videoStates).toHaveBeenCalledWith([a.videoId, b.videoId]);
    expect(a.bgUpload).toBeUndefined();
    expect(b.bgUpload).toBe('going');
    later(5000);
    await watch.tick();
    expect(videoStates).toHaveBeenCalledTimes(1);
    later(60_000);
    await watch.tick();
    expect(videoStates).toHaveBeenCalledTimes(2);
  });

  it('asks Studio too about a file whose monitor row shows no percent', async () => {
    const it1 = item('a.mp4');
    const videoStates = vi.fn(async () => [{ videoId: it1.videoId!, status: 'VIDEO_STATUS_PROCESSED', lengthSeconds: 9000 }]);
    const { doc, watch } = setup({ videoStates }, [it1], [it1.id]);
    doc.body.append(monitor([['a.mp4', 'Processing…']]));
    await watch.tick();
    expect(it1.bgUpload).toBeUndefined();
  });

  it('asks in groups of 50', async () => {
    const many = Array.from({ length: 51 }, (_, i) => item(`f${i}.mp4`));
    const videoStates = vi.fn(async (ids: string[]) => ids.map((videoId) => ({ videoId, status: 'VIDEO_STATUS_PROCESSED', lengthSeconds: 1 })));
    const { watch } = setup({ videoStates }, many);
    await watch.tick();
    expect(videoStates.mock.calls.map(([ids]) => ids.length)).toEqual([50, 1]);
    expect(many.every((i) => i.bgUpload === undefined)).toBe(true);
  });

  it('stops following a video Studio no longer knows, after two answers without it', async () => {
    const it1 = item('a.mp4');
    const videoStates = vi.fn(async () => []);
    const { watch, later } = setup({ videoStates }, [it1]);
    await watch.tick();
    expect(it1.bgUpload).toBe('going');
    later(60_000);
    await watch.tick();
    expect(it1.bgUpload).toBeUndefined();
  });

  it('looks at the page every few seconds, not on every tick', async () => {
    const it1 = item('a.mp4');
    const { doc, watch, later } = setup({}, [it1], [it1.id]);
    await watch.tick();
    doc.body.append(monitor([['a.mp4', '100% uploaded']]));
    later(800);
    await watch.tick();
    expect(it1.bgUpload).toBe('going');
    later(3000);
    await watch.tick();
    expect(it1.bgUpload).toBeUndefined();
  });

  it('does nothing in a tab that may not change the queue', async () => {
    const it1 = item('a.mp4');
    const { doc, watch, handed, changed } = setup({ canWrite: () => false }, [it1], [it1.id]);
    doc.body.append(monitor([['a.mp4', '100% uploaded']]), cutRow('a.mp4').row);
    await watch.tick();
    expect(handed).toHaveLength(0);
    expect(changed).not.toHaveBeenCalled();
    expect(it1.bgUpload).toBe('going');
  });
});

describe('createBgWatch: resuming a cut upload', () => {
  it("hands the kept file to its row's input, stamps when, and goes back to the list from the video's page", async () => {
    const it1 = item('blxd_992609.mp4');
    const { doc, d, watch, handed, changed, sentHere, now } = setup({}, [it1]);
    const r = cutRow('blxd_992609.mp4');
    doc.body.append(r.row);
    await watch.tick();
    expect(handed).toHaveLength(1);
    expect(handed[0]!.input).toBe(r.input);
    expect(handed[0]!.file.name).toBe('blxd_992609.mp4');
    expect(it1.bgUpload).toBe('going');
    expect(it1.bgResumedAt).toBe(now());
    expect(sentHere.has(it1.id)).toBe(true); // this page sends it now: its monitor speaks for it
    expect(changed).toHaveBeenCalledWith(it1);
    expect(d.back).toHaveBeenCalledTimes(1); // V4: Studio opened the video's page
  });

  it('resumes one upload per look', async () => {
    const a = item('a.mp4');
    const b = item('b.mp4');
    const { doc, watch, handed, later } = setup({}, [a, b]);
    doc.body.append(cutRow('a.mp4').row, cutRow('b.mp4').row);
    await watch.tick();
    expect(handed.map((h) => h.file.name)).toEqual(['a.mp4']);
    later(5000);
    await watch.tick();
    expect(handed.map((h) => h.file.name)).toEqual(['a.mp4', 'b.mp4']);
  });

  it('does not take a row for a file this page is still sending (an older upload of the same file is cut)', async () => {
    const it1 = item('a.mp4');
    const { doc, watch, handed } = setup({ titleOf: () => 'same title' }, [it1], [it1.id]);
    doc.body.append(monitor([['a.mp4', '40% uploaded']]), cutRow('a.mp4', 'same title').row);
    await watch.tick();
    expect(handed).toHaveLength(0);
    expect(it1.bgUpload).toBe('going');
  });

  it('does not hand a file again within ten minutes of a hand-off, in any tab (the list may not have caught up)', async () => {
    const it1 = item('a.mp4', { bgUpload: 'cut', bgResumedAt: 0 });
    const { doc, watch, handed, later } = setup({ hand: (input, file) => { handed.push({ input, file }); } }, [it1]);
    doc.body.append(cutRow('a.mp4').row);
    later(RESUMED_MS - 1000);
    await watch.tick();
    expect(handed).toHaveLength(0);
    later(4000); // past the ten minutes, and past the next look
    await watch.tick();
    expect(handed).toHaveLength(1);
  });

  it(`gives up after ${MAX_HANDS} hand-offs Studio keeps asking for, and says so once`, async () => {
    const it1 = item('a.mp4');
    const { doc, d, watch, handed, later } = setup({ hand: (input, file) => { handed.push({ input, file }); } }, [it1]);
    doc.body.append(cutRow('a.mp4').row);
    for (let k = 0; k < MAX_HANDS + 2; k++) {
      await watch.tick();
      later(RESUMED_MS + 1000);
    }
    expect(handed).toHaveLength(MAX_HANDS);
    expect(d.toast).toHaveBeenCalledTimes(1);
    expect(String(vi.mocked(d.toast).mock.calls[0]![0])).toContain('Resume upload');
  });

  it('works on the queue as it is after the file came (another tab saved meanwhile)', async () => {
    const old = item('a.mp4');
    const fresh = { ...old };
    let swap = () => {};
    const s = setup({ getFile: async (it) => { swap(); return new File(['x'], it.file.name); } }, [old]);
    swap = () => s.replace([fresh]);
    s.doc.body.append(cutRow('a.mp4').row);
    await s.watch.tick();
    expect(s.handed).toHaveLength(1);
    expect(fresh.bgUpload).toBe('going');
    expect(fresh.bgResumedAt).toBe(0);
    expect(s.changed).toHaveBeenLastCalledWith(fresh);
  });

  it('does not go back when a run started while Studio opened the page, nor from a page that is not the video\'s', async () => {
    const a = item('a.mp4');
    let resumable = true;
    const s = setup({ canResume: () => resumable, waitFor: async (fn) => { resumable = false; return fn(); } }, [a]);
    s.doc.body.append(cutRow('a.mp4').row);
    await s.watch.tick();
    expect(s.handed).toHaveLength(1);
    expect(s.d.back).not.toHaveBeenCalled();

    const b = item('b.mp4');
    const t = setup({ hand: (input, file) => { t.handed.push({ input, file }); } , path: () => '/channel/UC1/editing' }, [b]);
    t.doc.body.append(cutRow('b.mp4').row);
    await t.watch.tick();
    expect(t.handed).toHaveLength(1);
    expect(t.d.back).not.toHaveBeenCalled();
  });

  it('does not resume while the queue runs, an upload dialog is open or the tab is in the background', async () => {
    const it1 = item('a.mp4');
    const { doc, watch, handed } = setup({ canResume: () => false }, [it1]);
    doc.body.append(cutRow('a.mp4').row);
    await watch.tick();
    expect(handed).toHaveLength(0);
    expect(it1.bgUpload).toBe('cut'); // the card says it, and where it resumes
  });

  it('needs the video id and the uploaded title to know the row', async () => {
    const a = item('a.mp4', { videoId: '' });
    const b = item('b.mp4');
    const { doc, watch, handed } = setup({ titleOf: (it) => (it.file.name === 'b.mp4' ? '' : titleOf(it.file.name)) }, [a, b]);
    doc.body.append(cutRow('a.mp4').row, cutRow('b.mp4').row);
    await watch.tick();
    expect(handed).toHaveLength(0);
  });

  it("leaves two cards with the same file name to Studio's own Resume (it cannot tell which row is which)", async () => {
    const a = item('same.mp4', { id: 'one' });
    const b = item('same.mp4', { id: 'two', videoId: 'other000000' });
    const { doc, watch, handed } = setup({}, [a, b]);
    doc.body.append(cutRow('same.mp4').row);
    await watch.tick();
    expect(handed).toHaveLength(0);
  });

  it('marks the upload cut and says once what to do when its file cannot be read', async () => {
    const it1 = item('a.mp4');
    const { doc, d, watch, handed, later } = setup({ getFile: async () => { throw new Error('This file is no longer available — add it again'); } }, [it1]);
    doc.body.append(cutRow('a.mp4').row);
    await watch.tick();
    later(40_000);
    await watch.tick();
    expect(handed).toHaveLength(0);
    expect(it1.bgUpload).toBe('cut');
    expect(d.toast).toHaveBeenCalledTimes(1);
    expect(String(vi.mocked(d.toast).mock.calls[0]![0])).toContain('a.mp4');
  });
});
