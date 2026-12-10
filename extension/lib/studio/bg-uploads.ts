import { L } from '../i18n';
import type { QueueItem } from './queue-runner';
import { SEL } from './sel';

// Uploads Studio goes on with after a video's dialog closed. The queue presses Save about a minute
// after it hands Studio a file; a long video is still uploading then, in this page, and a reload or
// a closed tab cuts it off (2026-12-10: six videos of one run were cut by a reload while their cards
// all said Done). While such an upload goes on its card says so (QueueItem.bgUpload) and its files
// are kept (content-ui); a cut one is resumed here with that file. Seen in the owner's Chrome,
// 2026-12-10:
// V1 Studio's upload monitor lists one `li.row` per file this page uploads (SEL.monitorRow):
//    `.progress-title` is the file name, `.progress-status-text` says "46% uploaded" / "100% uploaded".
// V2 After a reload, the Content list's row of a cut upload shows the video's title, says "Upload
//    interrupted · Click "resume upload" and select <file name> to resume", and holds its own hidden
//    input[type=file][name=Filedata].
// V3 Another tab's Content list shows an upload still going elsewhere as "Video uploading 62%
//    uploaded", with no input: Studio offers the input only when no page uploads the file.
// V4 The same file put on that input (a DataTransfer and a change event, as injectUploadFile does)
//    resumes the upload where it stopped; Studio then opens the video's details page in-page
//    (/video/<id>/edit, no reload), and history.back() returns to the list.
// V5 creator/get_creator_videos: a cut upload is VIDEO_STATUS_UPLOADED with lengthSeconds "0", and so
//    is one that has just finished until processing starts; then lengthSeconds > 0, later
//    VIDEO_STATUS_PROCESSED. The API can say "Studio has the file", never "cut".
// Not seen: Studio in Thai. Only the file name, the title, the percent and the input are read.
export type BgUpload = 'going' | 'cut';
export interface VideoState { videoId: string; status: string; lengthSeconds: number }

type Doc = Pick<Document, 'querySelectorAll'>;
const text = (el: Element | null | undefined) => (el?.textContent || '').trim();
const squash = (s: string) => s.replace(/\s+/g, ' ').trim();
const PCT = /(\d{1,3})\s*%/;

// File name -> percent of every row of Studio's upload monitor (null: the row shows no percent).
// A name listed twice keeps the lower percent: an earlier upload's 100% must not end a newer one.
export function monitorPcts(doc: Doc): Map<string, number | null> {
  const out = new Map<string, number | null>();
  for (const row of doc.querySelectorAll(SEL.monitorRow)) {
    const name = text(row.querySelector(SEL.monitorTitle));
    if (!name) continue;
    const m = text(row.querySelector(SEL.monitorStatus)).match(PCT);
    const pct = m ? Math.min(100, Number(m[1])) : null;
    if (!out.has(name)) out.set(name, pct);
    else {
      const had = out.get(name)!;
      out.set(name, had === null || pct === null ? null : Math.min(had, pct));
    }
  }
  return out;
}

// Does this page still send a file (the unload guard asks)? A row without a percent counts.
export const uploadingHere = (doc: Doc): boolean => [...monitorPcts(doc).values()].some((p) => p === null || p < 100);

// How many of the queue's uploads this page is still sending (the warnings say it).
export function goingHere(doc: Doc, items: readonly QueueItem[]): number {
  const shown = monitorPcts(doc);
  return items.filter((it) => it.bgUpload === 'going' && shown.has(it.file.name) && (shown.get(it.file.name) ?? 0) < 100).length;
}

// The file name as a word of the row's text: "blxd_9.mp4" is not found in "a_blxd_9.mp4".
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const names = (rowText: string, name: string) => new RegExp(`(?:^|[\\s"'“‘(«])${esc(name)}(?=$|[\\s"'”’),.»])`).test(rowText);

// The input of the Content row that asks for this file (V2), or null. With a title, only a row that
// shows it: an older upload of the same file is another video, under another title.
export function resumeInput(doc: Doc, name: string, title = ''): HTMLInputElement | null {
  const want = squash(title);
  for (const row of doc.querySelectorAll(SEL.contentRow)) {
    const input = row.querySelector<HTMLInputElement>(SEL.resumeInput);
    const rowText = row.textContent || '';
    if (input && names(rowText, name) && squash(rowText).includes(want)) return input;
  }
  return null;
}

// V5: has Studio received the whole file? Unknown (no answer for the video) is no.
export const studioHasFile = (v: VideoState | undefined): boolean => !!v && (v.lengthSeconds > 0 || v.status === 'VIDEO_STATUS_PROCESSED');

// V4, the way injectUploadFile hands a file to Studio's own dialog.
export function handFile(input: HTMLInputElement, file: File): void {
  const dt = new DataTransfer();
  dt.items.add(file);
  input.files = dt.files;
  input.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
}

// The percents the last look read, for the live state the side panel shows (content-ui state()):
// they change every few seconds, so they are broadcast, not saved with the queue.
let livePcts: ReadonlyMap<string, number> = new Map();
export const bgPcts = (): Record<string, number> => Object.fromEntries(livePcts);

export const LOOK_MS = 3000; // how often the page is looked at (the tick comes every 0.8 s)
export const ASK_MS = 60_000; // how often Studio's API is asked about uploads this page does not show
export const ASK_MAX = 50; // ids per question, the page size of Studio's lists
export const MISSING_MAX = 2; // answers without a video before it is no longer followed (deleted)
export const RETRY_MS = 30_000; // a file that could not be read is tried again after this
// A row still asking within this of a hand-off (QueueItem.bgResumedAt, any tab) is a Content list
// that has not caught up: another tab's list is not redrawn while the upload goes on elsewhere.
export const RESUMED_MS = 10 * 60_000;
export const MAX_HANDS = 3; // hand-offs per page before Studio's asking is left to the user
export const BACK_WAIT_MS = 10_000;

export interface BgDeps {
  doc: Doc;
  items(): readonly QueueItem[];
  canWrite(): boolean; // this tab may change the queue: not another tab's mirror, not torn down
  canResume(): boolean; // nothing else drives Studio here: no run, no upload dialog, the tab in view
  changed(it: QueueItem): void; // saves and broadcasts; a finished item's files go (content-ui)
  getFile(it: QueueItem): Promise<File>;
  hand?(input: HTMLInputElement, file: File): void;
  path(): string;
  back(): void;
  titleOf(it: QueueItem): string; // the title the queue typed for its video ('' = unknown)
  sentHere(id: string): boolean; // this page handed the item's file to Studio: its monitor speaks for it
  markSent(id: string): void;
  videoStates?(ids: string[]): Promise<VideoState[] | null>;
  toast(msg: string): void;
  now?(): number;
  waitFor(fn: () => unknown, ms: number): Promise<unknown>;
}

type Patch = Pick<QueueItem, 'bgUpload' | 'bgResumedAt'>;

export function createBgWatch(d: BgDeps) {
  const now = d.now ?? Date.now;
  const hand = d.hand ?? handFile;
  const pcts = new Map<string, number>();
  livePcts = pcts;
  const failedAt = new Map<string, number>();
  const hands = new Map<string, number>();
  const missing = new Map<string, number>();
  const told = new Set<string>();
  let lastLook = -Infinity;
  let lastAsk = -Infinity;
  let busy = false;

  // The queue's own object for an id: another tab's save replaces the objects (queue-store), and
  // the watch waits on files, Studio's page and its API in between.
  const fresh = (id: string) => d.items().find((x) => x.id === id);
  function update(id: string, patch: Partial<Patch>, why: string): QueueItem | undefined {
    const it = fresh(id);
    if (!it) return undefined;
    const keys = Object.keys(patch) as (keyof Patch)[];
    if (keys.every((k) => it[k] === patch[k])) return it;
    Object.assign(it, patch);
    console.info(`[ytup] bg upload: "${it.file.name}"${it.videoId ? ` (${it.videoId})` : ''} ${why}`);
    d.changed(it);
    return it;
  }
  const finish = (id: string, how: string) => {
    pcts.delete(id);
    failedAt.delete(id);
    missing.delete(id);
    told.delete(id);
    update(id, { bgUpload: undefined }, `is at Studio (${how})`);
  };
  function tellOnce(id: string, msg: string): void {
    if (told.has(id)) return;
    told.add(id);
    d.toast(msg);
  }

  // V1, for files this page sent: after a reload its monitor is empty, and a row there of an
  // earlier upload of the same file says nothing about this one. Returns the items left to
  // Studio's API, and those this page is still sending.
  function readMonitor(list: QueueItem[]): { unseen: QueueItem[]; sending: Set<string> } {
    const shown = monitorPcts(d.doc);
    pcts.clear();
    const unseen: QueueItem[] = [];
    const sending = new Set<string>();
    for (const it of list) {
      const p = d.sentHere(it.id) ? shown.get(it.file.name) : undefined;
      if (p === undefined || p === null) {
        if (p === null) sending.add(it.id);
        unseen.push(it);
        continue;
      }
      if (p >= 100) { finish(it.id, 'monitor'); continue; }
      sending.add(it.id);
      pcts.set(it.id, p);
      if (it.bgUpload === 'cut') update(it.id, { bgUpload: 'going' }, 'is uploading in this page again');
    }
    return { unseen, sending };
  }

  // V2: the cut ones whose row asks for their file. The row must show the title the queue typed
  // (the uploads log, by video id): an older upload of the same file is another video. Two cards
  // with one file name are left to Studio's own Resume button.
  function findCut(list: QueueItem[], sending: Set<string>): [string, HTMLInputElement][] {
    const count = new Map<string, number>();
    for (const it of list) count.set(it.file.name, (count.get(it.file.name) || 0) + 1);
    const out: [string, HTMLInputElement][] = [];
    for (const it of list) {
      if (sending.has(it.id) || !it.videoId || count.get(it.file.name)! > 1) continue;
      if (it.bgResumedAt !== undefined && now() - it.bgResumedAt < RESUMED_MS) continue;
      const title = d.titleOf(it);
      const input = title ? resumeInput(d.doc, it.file.name, title) : null;
      if (!input) continue;
      pcts.delete(it.id);
      update(it.id, { bgUpload: 'cut' }, 'was cut off; Studio asks for its file');
      out.push([it.id, input]);
    }
    return out;
  }

  // V4. true: this look is over (the file went, or the page moved on while it came).
  async function resume(id: string, input: HTMLInputElement): Promise<boolean> {
    const first = fresh(id);
    if (!first || now() - (failedAt.get(id) ?? -Infinity) < RETRY_MS) return false;
    if ((hands.get(id) ?? 0) >= MAX_HANDS) {
      tellOnce(id, L(
        `Studio ยังขอไฟล์ "${first.file.name}" อยู่หลังจากส่งให้ ${MAX_HANDS} ครั้ง — กด "Resume upload" ในแถวของคลิปนี้แล้วเลือกไฟล์เอง`,
        `Studio still asks for "${first.file.name}" after it was handed over ${MAX_HANDS} times — click "Resume upload" on its row and pick the file yourself`,
      ));
      return false;
    }
    let file: File;
    try {
      file = await d.getFile(first);
    } catch (e) {
      failedAt.set(id, now());
      tellOnce(id, L(
        `การอัปโหลด "${first.file.name}" ถูกตัดกลางทาง และส่วนขยายอ่านไฟล์นี้ไม่ได้ (${(e as Error)?.message ?? e}) — กด "Resume upload" ในแถวของคลิปนี้ใน Studio แล้วเลือกไฟล์เดิม`,
        `The upload of "${first.file.name}" was cut off and the extension can't read its file (${(e as Error)?.message ?? e}) — click "Resume upload" on its row in Studio and pick the same file`,
      ));
      return false;
    }
    failedAt.delete(id);
    const it = fresh(id);
    if (!it?.bgUpload || !it.videoId || !d.canWrite() || !d.canResume()) return true;
    if (it.bgResumedAt !== undefined && now() - it.bgResumedAt < RESUMED_MS) return true; // another tab, meanwhile
    if (resumeInput(d.doc, it.file.name, d.titleOf(it)) !== input) return true;
    const page = `/video/${it.videoId}/`;
    hand(input, file);
    hands.set(id, (hands.get(id) ?? 0) + 1);
    d.markSent(id);
    told.delete(id);
    update(id, { bgUpload: 'going', bgResumedAt: now() }, 'resumed with the kept file');
    // Studio opens the video's details page; the next cut upload is resumed from the list. Only
    // that page is left again, and only while nothing else has started to drive Studio.
    if (await d.waitFor(() => d.path().startsWith(page), BACK_WAIT_MS) && d.path().startsWith(page) && d.canResume()) d.back();
    return true;
  }

  // V5, for what this page does not show: finished before a reload, or sent by another tab. A
  // video missing from MISSING_MAX answers in a row is gone from Studio: nothing to follow.
  async function askStudio(list: QueueItem[]): Promise<void> {
    lastAsk = now();
    for (let i = 0; i < list.length; i += ASK_MAX) {
      const part = list.slice(i, i + ASK_MAX);
      let states: VideoState[] | null;
      try {
        states = await d.videoStates!(part.map((it) => it.videoId!));
      } catch (e) {
        return void console.warn('[ytup] bg upload: video states', e);
      }
      if (!states || !d.canWrite()) return;
      const by = new Map(states.map((s) => [s.videoId, s]));
      for (const it of part) {
        const s = by.get(it.videoId!);
        if (s) {
          missing.delete(it.id);
          if (studioHasFile(s)) finish(it.id, "Studio's API");
          continue;
        }
        const n = (missing.get(it.id) ?? 0) + 1;
        missing.set(it.id, n);
        if (n >= MISSING_MAX) finish(it.id, 'no longer in Studio');
      }
    }
  }

  return {
    pct: (id: string): number | undefined => pcts.get(id),
    async tick(): Promise<void> {
      if (busy || !d.canWrite()) return;
      const t = now();
      if (t - lastLook < LOOK_MS) return;
      lastLook = t;
      const list = d.items().filter((it) => it.status === 'done' && !!it.bgUpload);
      if (!list.length) return void pcts.clear();
      busy = true;
      try {
        const { unseen, sending } = readMonitor(list);
        // A cut one's card says so in any tab; the file goes only from a tab free to drive Studio.
        const cut = findCut(list.filter((it) => fresh(it.id)?.bgUpload), sending);
        if (d.canResume()) for (const [id, input] of cut) if (await resume(id, input)) break; // one per look
        const ask = unseen.filter((it) => fresh(it.id)?.bgUpload && it.videoId);
        if (ask.length && d.videoStates && now() - lastAsk >= ASK_MS) await askStudio(ask);
      } finally {
        busy = false;
      }
    },
  };
}
export type BgWatch = ReturnType<typeof createBgWatch>;
