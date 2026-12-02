import { normText } from '../collab';
import { TITLE_MAX, VIDEO_EXT } from '../constants';
import { L } from '../i18n';
import { isSingleItem, singleCfg, singleMeta, type UploadMeta } from '../single-track';
import { makeTitle, renderDesc, renderTags } from '../template';
import { detailsOpen, fillDetails, getDetailsHost, getDialog, getTitleBox, onEditPage, sleep, uploadDialogOpen, waitFor } from './automation';
import { buildVars, channelProblem } from './channel';
import { ui } from './page-ui';
import { isVideo, running } from './queue-runner';
import { SEL } from './sel';
import { active, counters, save, settings } from './state';
import { goToVisibility, injectingFile } from './upload-dialog';
import { videoDuration } from './video-duration';

// ===== โหมดอัปโหลดเองทีละไฟล์: เติมข้อมูลอัตโนมัติ =====
let session: { originalName: string; n: number } | null = null;

// The one video picked or dropped in Studio's own dialog, and its length being read: a short
// one is filled in as a single track (lib/single-track.ts). Studio only shows the file's name
// (as the title), so the dialog is matched to the pick by that name.
let pick: { name: string; length: Promise<number> } | null = null;
const PICK_WAIT_MS = 5000; // how long the fill waits for the length before using the preset
export function notePick(file: File): void {
  pick = { name: file.name, length: videoDuration(file).catch(() => 0) };
}
const baseName = (name: string) => normText(name.replace(VIDEO_EXT, ''));
// Studio titles the video with its file name, cut to TITLE_MAX characters.
const sameVideo = (fileName: string, title: string) => {
  const b = baseName(fileName), t = normText(title);
  return !!t && (b === t || (t.length >= TITLE_MAX && b.startsWith(t)));
};
async function pickedLength(title: string): Promise<{ name: string; duration: number } | null> {
  const p = pick;
  if (!p || !sameVideo(p.name, title)) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<number>((resolve) => { timer = setTimeout(() => resolve(0), PICK_WAIT_MS); });
  const duration = await Promise.race([p.length, late]).finally(() => clearTimeout(timer));
  return { name: p.name, duration };
}

// What the open dialog gets: a single track's details when its file is short enough (and was
// picked in this page), otherwise the default preset's, numbered `n`.
export async function dialogMeta(originalName: string, n: number): Promise<{ single: boolean; meta: UploadMeta }> {
  const picked = onEditPage() ? null : await pickedLength(originalName);
  const cfg = singleCfg(settings);
  if (picked && isSingleItem({ duration: picked.duration }, cfg)) {
    return { single: true, meta: singleMeta(buildVars(picked.name, 0, ''), cfg) };
  }
  const p = active();
  const vars = buildVars(originalName, n, '', { preset: p });
  return { single: false, meta: { title: makeTitle(p, vars), description: renderDesc(p, vars), tags: renderTags(p, vars), visibility: p.visibility || 'PRIVATE' } };
}

async function applyToOpenDialog() {
  if (!detailsOpen()) return ui.toast(L('ยังไม่ได้เปิดหน้ากรอกรายละเอียดของ YouTube', 'YouTube details page is not open yet'));
  const p = active();
  if (!session) session = { originalName: normText(getTitleBox(getDetailsHost())!.textContent), n: 0 };
  const s = session; // the poll may drop the session while this waits
  const { single, meta } = await dialogMeta(s.originalName, s.n || (counters[p.id] || 0) + 1);
  // Closed (or another video opened) while its length was being read: nothing to fill here.
  if (session !== s) return;
  // A single track takes no EP number from the preset.
  if (!single) s.n = s.n || (counters[p.id] || 0) + 1;
  const tagsOk = await fillDetails({ title: meta.title, description: meta.description, tags: meta.tags });
  if (!single) {
    counters[p.id] = Math.max(counters[p.id] || 0, s.n);
    save('counters', counters);
  }
  // หน้าแก้ไขคลิปไม่มีขั้น Next/การเปิดเผย — ข้ามไป แล้วเตือนให้กด Save ของ YouTube เอง
  if (settings.autoNext && !onEditPage()) await goToVisibility(meta.visibility);
  const title = meta.title;
  const note = (tagsOk ? '' : L(' (หาช่องแท็กไม่เจอ)', ' (tags field not found)')) + (single ? L(' · ซิงเกิล', ' · single track') : '');
  ui.toast(onEditPage()
    ? L(`ใส่ข้อมูลแล้ว: ${title}${note} — กด Save ของ YouTube เพื่อบันทึก`, `Details filled in: ${title}${note} — press YouTube's Save to keep it`)
    : L(`ใส่ข้อมูลแล้ว: ${title}${note}`, `Details filled in: ${title}${note}`));
  ui.presetPreview();
}

// The queue's own uploads hand files to Studio's dialog too (injectingFile, a run): not picks.
const notePicked = (files: FileList | File[] | null | undefined, inDialog: boolean) => {
  if (running || injectingFile || !inDialog || files?.length !== 1 || !isVideo(files[0]!)) return;
  notePick(files[0]!);
};

// Returns a disposer, so the poller stops when the extension is reloaded under the page.
export function installManualFill(): () => void {
const poll = setInterval(async () => {
  if (running) return;
  if (!uploadDialogOpen()) {
    session = null;
    return;
  }
  if (session || !detailsOpen()) return;
  const s = (session = { originalName: '', n: 0 });
  const titleBox = getTitleBox(getDialog());
  s.originalName = (await waitFor(() => titleBox!.textContent!.trim(), 8000)) || '';
  const problem = channelProblem();
  if (problem) ui.toast(L('⚠️ ระวังอัปผิดช่อง: ', '⚠️ Possible wrong channel: ') + problem);
  if (session === s && settings.autoApply && !running && !problem) {
    await sleep(800);
    if (session === s) applyToOpenDialog();
  }
}, 1000);
  // Capture phase, before Studio's own handlers; nothing is stopped or changed.
  const ac = new AbortController();
  document.addEventListener('change', (e: Event) => {
    const t = e.target as HTMLInputElement | null;
    if (t?.type === 'file') notePicked(t.files, !!t.closest?.(SEL.dialog));
  }, { capture: true, signal: ac.signal });
  document.addEventListener('drop', (e: DragEvent) => {
    notePicked(e.dataTransfer?.files, !!(e.target as Element | null)?.closest?.(SEL.dialog));
  }, { capture: true, signal: ac.signal });
  return () => {
    clearInterval(poll);
    ac.abort();
  };
}

export { session, applyToOpenDialog };
