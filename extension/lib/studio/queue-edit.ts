import { fixChapters } from '../chapters';
import { L } from '../i18n';
import { ui } from './page-ui';
import { bridgeFiles, dropFiles, lostFile } from './queue-files';
import { thumbPreview } from './thumb-preview';
import { addQueued, assignNumbers, bumpEditRev, currentItemId, fileMeta, isImg, isTxt, queue, readText, running, saveMemo, setItem, type FileSrc, type QFile, type QueueItem } from './queue-runner';
import { singleCfg } from '../single-track';
import { activeId, onStored, presets, settings } from './state';

// The drawer's queue-card controls (UI section 3752–4024) and its "Apply to all" button,
// as operations the side panel sends. Each does what the control's handler did, then
// what updateItemUI()/renderQueue() did to the data: remember the edits (saveMemo) and
// save + tell the panel (ui.queue()).
export type QueueEdit =
  | { op: 'title'; id: string; title: string }
  | { op: 'resetTitle'; id: string }
  | { op: 'artists'; id: string; artists: string }
  | { op: 'publishAt'; id: string; at: number | null }
  | { op: 'preset'; id: string; presetId: string }
  | { op: 'move'; id: string; by: -1 | 1 }
  | { op: 'presetAll'; presetId: string }
  | { op: 'attach'; id: string; fileIds: string[] }
  | { op: 'dropTxt'; id: string }
  | { op: 'dropThumb'; id: string }
  | { op: 'fixTracklist'; id: string }
  | { op: 'single'; id: string; single: boolean | null } // null = decided by length again
  | { op: 'template'; id: string; templateId: string };

// The card's inputs were disabled unless the item was waiting or had failed; the item
// the run is fetching a file for is still 'pending' but is no longer the user's.
const canEdit = (it: QueueItem | undefined): it is QueueItem =>
  !!it && (it.status === 'pending' || it.status === 'error') && it.id !== currentItemId();
const done = () => {
  bumpEditRev();
  saveMemo();
  ui.queue();
};

export async function editQueue(e: QueueEdit): Promise<void> {
  if (e.op === 'presetAll') {
    // Not the item the run is fetching a file for (Phase 2: the run owns it from then on).
    if (!presets.some((p) => p.id === e.presetId)) return;
    for (const it of queue) if (canEdit(it)) { it.presetId = e.presetId; it.titleEdited = false; }
    assignNumbers();
    return done();
  }
  const it = queue.find((x) => x.id === e.id);
  if (e.op === 'attach') return attach(it, e.fileIds);
  if (!canEdit(it)) return;
  switch (e.op) {
    case 'title':
      it.title = e.title;
      it.titleEdited = true;
      break;
    case 'resetTitle':
      it.titleEdited = false;
      assignNumbers();
      break;
    case 'artists':
      it.artists = e.artists;
      it.artistsEdited = !!e.artists.trim();
      assignNumbers();
      break;
    case 'publishAt':
      it.publishEdited = !!e.at;
      it.publishAt = e.at || null;
      break;
    case 'preset':
      if (!presets.some((p) => p.id === e.presetId)) return;
      it.presetId = e.presetId;
      it.titleEdited = false;
      assignNumbers();
      break;
    case 'move': {
      const i = queue.indexOf(it);
      const other = queue[i + e.by];
      if (!canEdit(other)) return;
      [queue[i], queue[i + e.by]] = [other, it];
      assignNumbers();
      break;
    }
    case 'dropTxt':
      it.txt = '';
      it.txtName = '';
      it.titleEdited = false;
      assignNumbers();
      break;
    case 'dropThumb':
      if (it.thumb) dropFiles([{ id: it.thumb.id, src: it.thumb.src }]);
      it.thumb = null;
      break;
    case 'fixTracklist': {
      const fx = it.txt ? fixChapters(it.txt) : null;
      if (!fx || !fx.changes.length) return;
      it.txt = fx.text;
      it.titleEdited = false;
      assignNumbers();
      ui.toast(L('แก้ tracklist แล้ว: ', 'Tracklist fixed: ') + fx.changes.join(' · '));
      break;
    }
    case 'single':
      if (e.single === null) delete it.single;
      else it.single = e.single;
      it.titleEdited = false;
      assignNumbers();
      break;
    case 'template':
      if (!singleCfg(settings).templates.some((t) => t.id === e.templateId)) return;
      it.templateId = e.templateId;
      break;
  }
  done();
}

// attachToItem(): .txt files become the description, an image the thumbnail. The panel
// stored the files' handles under fresh ids; files no item keeps are let go.
async function attach(it: QueueItem | undefined, ids: string[]): Promise<void> {
  if (!canEdit(it)) return dropFiles(ids.map((id) => ({ id, src: 'bridge' })));
  const { files, failed } = await bridgeFiles(ids);
  if (failed.length) {
    ui.toast(L(`เพิ่มไม่ได้ ${failed.length} ไฟล์: `, `Could not add ${failed.length} file(s): `) + failed[0]!.reason);
    dropFiles(failed.map((f) => ({ id: f.id, src: 'bridge' as const })));
  }
  if (!canEdit(it)) return dropFiles(files.map((f) => ({ id: f.qid, src: f.src })));
  // Read every .txt before touching the item: the run can take it during an await. One that
  // can't be read is a failed file like the bridge's (handleQueueAdd); the rest still attach.
  const texts = new Map<string, string>();
  const previews = new Map<string, string | undefined>();
  const unreadable: { id: string; reason: string }[] = [];
  for (const f of files) {
    if (isImg(f) && !isTxt(f)) previews.set(f.qid, await thumbPreview(f));
    if (!isTxt(f)) continue;
    try {
      texts.set(f.qid, await readText(f));
    } catch (e) {
      unreadable.push({ id: f.qid, reason: (e as Error)?.message ?? String(e) });
    }
  }
  if (unreadable.length) {
    ui.toast(L(`เพิ่มไม่ได้ ${unreadable.length} ไฟล์: `, `Could not add ${unreadable.length} file(s): `) + unreadable[0]!.reason);
    dropFiles(unreadable.map((f) => ({ id: f.id, src: 'bridge' as const })));
  }
  const usable = files.filter((f) => !unreadable.some((u) => u.id === f.qid));
  if (!canEdit(it)) return dropFiles(usable.map((f) => ({ id: f.qid, src: f.src })));
  if (!usable.length) return;
  const unused: { qid: string; src: FileSrc }[] = [];
  for (const f of usable) {
    if (isTxt(f)) {
      it.txt = texts.get(f.qid) ?? '';
      it.txtName = f.name;
      unused.push(f); // read: the file itself is no longer needed
    } else if (isImg(f)) {
      if (it.thumb) unused.push({ qid: it.thumb.id, src: it.thumb.src });
      it.thumb = { id: f.qid, src: f.src, ...fileMeta(f), preview: previews.get(f.qid) };
    } else unused.push(f);
  }
  if (unused.length) dropFiles(unused.map((f) => ({ id: f.qid, src: f.src })));
  it.titleEdited = false;
  assignNumbers();
  done();
}

// queue:relink. The panel's Re-add files banner stored a handle under each of these item ids:
// lost page files picked again. Each one still lost becomes a bridge file and waits again, as
// Retry does, with everything else on its card kept. Answers the ids it took (the panel's toast
// counts them). A handle no lost item takes is let go, unless its item is already a bridge file
// (the handle is that item's own). Refused (another tab runs the queue): nothing is taken.
const notBridge = (id: string) => queue.find((x) => x.id === id)?.src !== 'bridge';
export async function handleQueueRelink(ids: unknown, mayEdit: () => Promise<boolean>): Promise<string[]> {
  if (!isIds(ids)) return [];
  const taken = (await mayEdit()) ? queue.filter((it) => ids.includes(it.id) && lostFile(it) && canEdit(it)) : [];
  for (const it of taken) {
    it.src = 'bridge';
    setItem(it, 'pending');
  }
  const left = ids.filter((id) => !taken.some((it) => it.id === id) && notBridge(id));
  if (left.length) dropFiles(left.map((id) => ({ id, src: 'bridge' as const })));
  if (taken.length) {
    assignNumbers();
    done();
  }
  return taken.map((it) => it.id);
}

// Presets, the default preset, EP counters and settings are changed in the side panel.
// The drawer re-rendered the queue after each (refreshLabels / renderQueue): titles and
// numbers follow, and items whose preset was deleted move to the default preset.
// Coalesced: one write from the panel can change several keys. Every Studio tab hears
// every change, and an idle tab writing its whole copy could land after another tab's card
// edit and undo it. So titles and numbers, which every tab works out again from the stored
// presets / counters / settings (here, and at load), stay in memory unless this tab runs the
// queue; only a move to the default preset is saved. The panel re-reads the view on any
// stored change itself.
export function followStoredChanges(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const requeue = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const before = JSON.stringify(queue);
      let moved = false;
      // Not an item the run is working on: its upload keeps the preset it started with.
      const owned = (it: QueueItem) => it.status === 'uploading' || it.status === 'review' || it.id === currentItemId();
      for (const it of queue) {
        if (owned(it) || presets.some((p) => p.id === it.presetId)) continue;
        it.presetId = activeId;
        bumpEditRev();
        moved = true;
      }
      assignNumbers();
      if ((moved || running) && JSON.stringify(queue) !== before) ui.queue();
    }, 0);
  };
  const offs = ['presets', 'activeId', 'counters', 'settings'].map((k) => onStored(k, requeue));
  // Once at load too: a preset deleted while no Studio tab was open left its items on a
  // missing id (the drawer's queue lived in the page, so it never saw that case).
  requeue();
  return () => {
    clearTimeout(timer);
    for (const off of offs) off();
  };
}

const isStr = (v: unknown): v is string => typeof v === 'string';
const isIds = (v: unknown): v is string[] => Array.isArray(v) && v.every(isStr);
// Only a well-formed edit gets through: the payload crosses a message boundary.
function asEdit(d: unknown): QueueEdit | null {
  if (!d || typeof d !== 'object') return null;
  const e = d as Record<string, unknown>;
  switch (e.op) {
    case 'title': return isStr(e.id) && isStr(e.title) ? (e as QueueEdit) : null;
    case 'artists': return isStr(e.id) && isStr(e.artists) ? (e as QueueEdit) : null;
    case 'publishAt': return isStr(e.id) && (e.at === null || typeof e.at === 'number') ? (e as QueueEdit) : null;
    case 'preset': return isStr(e.id) && isStr(e.presetId) ? (e as QueueEdit) : null;
    case 'presetAll': return isStr(e.presetId) ? (e as QueueEdit) : null;
    case 'move': return isStr(e.id) && (e.by === -1 || e.by === 1) ? (e as QueueEdit) : null;
    case 'attach': return isStr(e.id) && isIds(e.fileIds) ? (e as QueueEdit) : null;
    case 'resetTitle': case 'dropTxt': case 'dropThumb': case 'fixTracklist': return isStr(e.id) ? (e as QueueEdit) : null;
    case 'single': return isStr(e.id) && (e.single === null || typeof e.single === 'boolean') ? (e as QueueEdit) : null;
    case 'template': return isStr(e.id) && isStr(e.templateId) ? (e as QueueEdit) : null;
    default: return null;
  }
}

// queue:edit. Refused (another tab runs the queue): the files the panel stored for an
// attach are not needed.
export async function handleQueueEdit(data: unknown, mayEdit: () => Promise<boolean>): Promise<void> {
  const e = asEdit(data);
  if (!e) return;
  if (await mayEdit()) await editQueue(e);
  else if (e.op === 'attach') dropFiles(e.fileIds.map((id) => ({ id, src: 'bridge' as const })));
}

// queue:add, with the same let-go when refused. Files that can't be read are let go too.
// It never rejects once it has taken files: the panel forgets every handle of a rejected
// queue:add, and a video queued before a later failure still needs its file (addQueued has
// already let go of what no item keeps).
// A payload that isn't a list of ids is ignored, as asEdit does for queue:edit.
export async function handleQueueAdd(ids: unknown, mayEdit: () => Promise<boolean>): Promise<void> {
  if (!isIds(ids)) return;
  if (!(await mayEdit())) return dropFiles(ids.map((id) => ({ id, src: 'bridge' as const })));
  const { files: got, failed } = await bridgeFiles(ids);
  // A .txt is read now: one that can't be read is a failed file like the bridge's, and the
  // rest of the drop is still added with its summary and remembered edits (addFiles stops
  // at the first .txt it can't read).
  const files: QFile[] = [];
  for (const f of got) {
    if (!isTxt(f)) {
      files.push(f);
      continue;
    }
    try {
      const copy = new File([await f.arrayBuffer()], f.name, { type: f.type, lastModified: f.lastModified });
      files.push(Object.assign(copy, { qid: f.qid, src: f.src }));
    } catch (e) {
      failed.push({ id: f.qid, reason: (e as Error)?.message ?? String(e) });
    }
  }
  if (failed.length) {
    ui.toast(L(`เพิ่มไม่ได้ ${failed.length} ไฟล์: `, `Could not add ${failed.length} file(s): `) + failed[0]!.reason);
    dropFiles(failed.map((f) => ({ id: f.id, src: 'bridge' as const })));
  }
  if (!files.length) return;
  try {
    await addQueued(files);
  } catch (e) {
    console.error('[ytup] queue:add', e);
    const left = files.filter((f) => !queue.some((it) => it.id === f.qid || it.thumb?.id === f.qid)).length;
    ui.toast(L(`เพิ่มไม่ได้ ${left} ไฟล์: `, `Could not add ${left} file(s): `) + ((e as Error)?.message ?? String(e)));
    ui.queue(); // what was queued before the failure is saved and shown
  }
}
