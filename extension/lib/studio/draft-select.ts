import { pickCollabFromPage } from '../claims/claims';
import type { CollabRow } from '../claims/types';
import { L } from '../i18n';
import { isVisible } from './automation';
import { h } from './dom';
import { ui } from './page-ui';
import { addDrafts, type DraftRow } from './queue-runner';
import { active } from './state';
import { SEL } from './sel';
import { TXT } from './txt';

// "Apply preset (N)" and "🤝 Collab (N)" in the bar Studio shows over the Content list while rows
// are ticked: ticked drafts go into the upload queue with the active preset, and ticked uploaded
// videos go straight to the side panel's Tools → Collab tab already selected.
const BUTTON_ID = 'ytup-apply-preset';
const COLLAB_BUTTON_ID = 'ytup-collab-select';
const LENGTH = /^\d{1,2}(?::\d{2}){1,2}$/; // the thumbnail's "58:26" or "1:02:03"
const VIS_MAP: Record<string, string> = {
  public: 'public', unlisted: 'unlisted', private: 'private', scheduled: 'scheduled',
  สาธารณะ: 'public', ไม่แสดง: 'unlisted', ส่วนตัว: 'private', ตั้งเวลาไว้: 'scheduled',
};
const BAR_BTN_STYLE = 'align-self:center;margin:0 8px;padding:8px 14px;border:0;border-radius:18px;background:#3ea6ff;color:#0f0f0f;font:500 14px Roboto,Arial,sans-serif;cursor:pointer;white-space:nowrap';

const seconds = (t: string) => t.split(':').reduce((s, x) => s * 60 + Number(x), 0);
// A row's video id: its links (a published video's) or its thumbnail address (a draft has no link).
const rowId = (row: Element) => {
  const a = [...row.querySelectorAll('a[href]')].map((x) => x.getAttribute('href') || '').find((href) => /\/video\/[\w-]{11}/.test(href));
  const img = [...row.querySelectorAll('img')].map((x) => x.getAttribute('src') || '').find((src) => /\/vi\/[\w-]{11}\//.test(src));
  return ((a || '').match(/\/video\/([\w-]{11})/) || (img || '').match(/\/vi\/([\w-]{11})\//) || [])[1] || '';
};
const isDraft = (row: Element) => [...row.querySelectorAll(SEL.button)].some((b) => TXT.editDraft.test((b.textContent || '').trim()));
const rowLength = (row: Element) => {
  const length = [...row.querySelectorAll('*')].find((e) => !e.children.length && LENGTH.test((e.textContent || '').trim()));
  return length ? seconds(length.textContent!.trim()) : 0;
};
const rowPrivacy = (row: Element) => {
  const leaf = [...row.querySelectorAll('*')].find((e) => !e.children.length && Object.hasOwn(VIS_MAP, (e.textContent || '').trim().toLowerCase()));
  return leaf ? VIS_MAP[(leaf.textContent || '').trim().toLowerCase()]! : '';
};
const checkedRows = (doc: Document) => [...doc.querySelectorAll(SEL.contentRow)].filter((r) => {
  const box = r.querySelector(SEL.rowCheckbox);
  return !!box && (box.hasAttribute('checked') || box.querySelector('[role=checkbox]')?.getAttribute('aria-checked') === 'true');
});

// The ticked rows of the Content list: the drafts, and how many ticked rows are not drafts.
export function tickedRows(doc: Document = document): { drafts: DraftRow[]; others: number } {
  const drafts: DraftRow[] = [];
  let others = 0;
  for (const row of checkedRows(doc)) {
    const videoId = rowId(row);
    if (!videoId || !isDraft(row)) { others++; continue; }
    drafts.push({ videoId, title: (row.querySelector(SEL.rowTitle)?.textContent || '').trim() || videoId, duration: rowLength(row) });
  }
  return { drafts, others };
}

// The ticked non-draft videos of the Content list, for sending straight to Tools → Collab.
export function tickedVideos(doc: Document = document): { videos: CollabRow[]; drafts: number } {
  const videos: CollabRow[] = [];
  let drafts = 0;
  for (const row of checkedRows(doc)) {
    const videoId = rowId(row);
    if (!videoId || isDraft(row)) { drafts++; continue; }
    videos.push({
      videoId,
      video: (row.querySelector(SEL.rowTitle)?.textContent || '').trim() || videoId,
      privacy: rowPrivacy(row),
      length: rowLength(row),
    });
  }
  return { videos, drafts };
}

function apply(doc: Document) {
  const { drafts, others } = tickedRows(doc);
  // First, before any other message: the panel opens only inside the click's user gesture
  // (seen 2026-10-15: asked after the "added" toast's message, it did not open).
  if (drafts.length) ui.openDrawer('queue');
  if (drafts.length) addDrafts(drafts);
  if (others) ui.toast(L(`ข้าม ${others} คลิปที่ไม่ใช่ฉบับร่าง`, `Skipped ${others} video(s) that are not drafts`));
}

// Keeps the button in Studio's bar (Studio draws the bar again as the ticks change) and its count
// up to date. Returns a disposer, so it stops when the extension is reloaded under the page.
export function installDraftApply(doc: Document = document): () => void {
  const tick = () => {
    const bar = [...doc.querySelectorAll<HTMLElement>(SEL.bulkActions)].find(isVisible);
    const old = doc.getElementById(BUTTON_ID);
    const n = bar ? tickedRows(doc).drafts.length : 0;
    if (!bar || !n) return void old?.remove();
    // After Studio's own buttons in the bar's row (seen 2026-10-15: div.toolbar holds "Add to
    // playlist" and "More actions"); on the bar itself the button fell below it, over the list.
    const row = bar.querySelector<HTMLElement>(SEL.bulkToolbar) || bar;
    const btn = old && row.contains(old) ? old : row.appendChild(h('button', {
      id: BUTTON_ID, type: 'button',
      style: BAR_BTN_STYLE,
      onclick: () => apply(doc),
    }));
    if (old && old !== btn) old.remove();
    const name = active().label;
    const label = L(`ใช้พรีเซ็ต (${n})`, `Apply preset (${n})`);
    const title = L(`ใส่ฉบับร่าง ${n} คลิปที่เลือกเข้าคิวด้วยพรีเซ็ต "${name}" แล้วกดเริ่มอัปโหลดในแผง`, `Queue the ${n} ticked draft(s) with preset "${name}", then press Start upload in the panel`);
    if (btn.textContent !== label) btn.textContent = label;
    if (btn.title !== title) btn.title = title;
  };
  const timer = setInterval(tick, 1000);
  return () => { clearInterval(timer); doc.getElementById(BUTTON_ID)?.remove(); };
}

function sendToCollab(doc: Document) {
  const { videos, drafts } = tickedVideos(doc);
  // First, inside the click's user gesture, so Chrome lets the side panel open.
  if (videos.length) ui.openDrawer('claims');
  if (videos.length) pickCollabFromPage(videos);
  if (drafts) ui.toast(L(`ข้าม ${drafts} คลิปที่เป็นฉบับร่าง (เชิญ Collab ได้เฉพาะคลิปที่อัปเสร็จแล้ว)`, `Skipped ${drafts} draft(s) (Collab works on uploaded videos only)`));
}

// Keeps "🤝 Collab (N)" in Studio's bulk selection bar while non-draft videos are ticked.
export function installCollabSelect(doc: Document = document): () => void {
  const tick = () => {
    const bar = [...doc.querySelectorAll<HTMLElement>(SEL.bulkActions)].find(isVisible);
    const old = doc.getElementById(COLLAB_BUTTON_ID);
    const n = bar ? tickedVideos(doc).videos.length : 0;
    if (!bar || !n) return void old?.remove();
    const row = bar.querySelector<HTMLElement>(SEL.bulkToolbar) || bar;
    const btn = old && row.contains(old) ? old : row.appendChild(h('button', {
      id: COLLAB_BUTTON_ID, type: 'button',
      style: BAR_BTN_STYLE,
      onclick: () => sendToCollab(doc),
    }));
    if (old && old !== btn) old.remove();
    const label = `🤝 Collab (${n})`;
    const title = L(`ส่ง ${n} คลิปที่เลือกไปแท็บ Collab ในแผงด้านข้างเพื่อเชิญผู้ร่วมสร้าง`, `Send the ${n} ticked video(s) to the side panel's Collab tab to invite collaborators`);
    if (btn.textContent !== label) btn.textContent = label;
    if (btn.title !== title) btn.title = title;
  };
  const timer = setInterval(tick, 1000);
  return () => { clearInterval(timer); doc.getElementById(COLLAB_BUTTON_ID)?.remove(); };
}
