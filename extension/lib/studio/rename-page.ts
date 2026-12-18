import { L } from '../i18n';
import { getDetailsHost, getTitleBox, isVisible, setEditable, waitFor } from './automation';
import { savePage, unsavedChanges, type PageResult } from './reschedule-page';

// Rename's clicks on a video's edit page (/video/<id>/edit): the title box is the same one the
// upload dialog has (automation.ts getDetailsHost covers both). The title on the page must still
// be the one the person saw (`from`); then the new one goes in through setEditable, as uploads type
// it, and the page's Save takes it (savePage). `already`: the page has the new title (a Save that
// landed before a reload). `skipped`: the title changed since the list, so it is left alone.
export type RenamePageResult = PageResult & { skipped?: string; already?: boolean };

const box = () => { const b = getTitleBox(getDetailsHost()); return b && isVisible(b) ? b : null; };
const text = (b: HTMLElement) => (b.textContent || '').trim();

export async function renameOnEditPage(from: string, to: string, stage: (idx: number, detail: string) => void, stillOn: () => boolean): Promise<RenamePageResult> {
  const b = await waitFor(box, 25000);
  if (!b) return { error: L('ไม่พบช่องชื่อในหน้ารายละเอียดคลิป', 'Title field not found on the video page'), dirty: false };
  const now = text(b);
  if (now === to.trim()) return { error: '', dirty: false, already: true };
  if (now !== from.trim()) return { error: '', dirty: false, skipped: L('ชื่อถูกแก้ใน Studio แล้ว', 'Changed in Studio') };
  if (!stillOn()) return { error: L('หยุดแล้ว', 'Stopped'), dirty: false };
  stage(1, L('ใส่ชื่อใหม่…', 'Typing the new title…'));
  setEditable(b, to);
  if (!(await waitFor(() => text(b) === to.trim(), 5000))) return { error: L('ใส่ชื่อใหม่ไม่ได้', "Couldn't type the new title"), dirty: unsavedChanges() };
  if (!stillOn()) return { error: L('หยุดแล้ว', 'Stopped'), dirty: unsavedChanges() };
  return savePage(stage, 2);
}
