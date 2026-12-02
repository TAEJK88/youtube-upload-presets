import { listScheduled, startRescheduleRun } from '../claims/claims';
import { L } from '../i18n';
import type { RescheduleList, RescheduleResult } from '../messages';
import { scheduleProblem } from './queue-runner';

// Reschedule, the Tools tab's group: the panel lists the channel's scheduled videos (reschedule:list)
// and sends the picked ids, each with the new time it showed (reschedule:apply: the Schedule
// releases cadence from a new first time, oldest first). This tab reads the channel afresh, checks
// every new time and starts the run (claims.ts startRescheduleRun), which sets each time through
// Studio's own Visibility dialog and Save, one video at a time behind the automation lock.
export type Slot = { videoId: string; title: string; at: number };
export type Moved = Slot & { to: number };
const MAX_IDS = 1000; // listScheduled reads at most 200 videos; anything longer is not the panel's

const readFailed = () => L('อ่านเวลาปล่อยปัจจุบันไม่ได้ ลองใหม่อีกครั้ง', "Couldn't read the current release times, try again");
const fresh = () => listScheduled().catch((e) => { console.warn('[ytup] reschedule read', e); return null; });

// reschedule:list — a failed read is an error, never an empty list (that would read "nothing scheduled").
export async function rescheduleList(): Promise<RescheduleList> {
  const videos = await fresh();
  return videos ? { videos } : { error: readFailed() };
}

// reschedule:apply — the panel sends each ticked video with the time it showed (`at`) and the new
// time the person confirmed (`to`). Panel-to-tab data: checked before anything is read or started. The
// fresh read must still hold every one of them at its shown time (±1 min), or nothing starts: the
// move is from the times the person confirmed, never from ones they did not see (reviewer-1).
const SAME_TIME_MS = 60_000;
type Picked = { videoId: string; at: number; to: number };
const isTime = (t: unknown): t is number => typeof t === 'number' && Number.isFinite(t);
const isPicked = (x: unknown): x is Picked => !!x && typeof x === 'object' && typeof (x as Picked).videoId === 'string' && isTime((x as Picked).at) && isTime((x as Picked).to);
export async function rescheduleApply(d: unknown): Promise<RescheduleResult> {
  const v = d as { items?: unknown } | null;
  const items = v && typeof v === 'object' && Array.isArray(v.items) ? v.items : [];
  if (!items.length || items.length > MAX_IDS || !items.every(isPicked) || new Set(items.map((x) => x.videoId)).size !== items.length) {
    return { error: L('คำขอเลื่อนเวลาผิดรูปแบบ', 'Malformed reschedule request') };
  }
  const list = await fresh();
  if (!list) return { error: readFailed() };
  const moved: Moved[] = [];
  for (const p of items) {
    const now = list.find((s) => s.videoId === p.videoId);
    if (!now || Math.abs(now.at - p.at) > SAME_TIME_MS) return { error: L('เวลาปล่อยเปลี่ยนไปแล้ว อ่านรายการใหม่', 'The release times changed, reload the list') };
    moved.push({ videoId: p.videoId, title: now.title, at: p.at, to: p.to });
  }
  const problem = moved.map((m) => scheduleProblem(m.to)).find(Boolean);
  if (problem) return { error: problem };
  const refused = await startRescheduleRun(moved.map((m) => ({ videoId: m.videoId, video: m.title, at: m.to })));
  if (refused) return { error: refused };
  return { started: moved.length };
}
