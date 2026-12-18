import { channelName, listForRename, startRenameRun } from '../claims/claims';
import { TITLE_MAX } from '../constants';
import { L } from '../i18n';
import type { RenameList, RenameResult } from '../messages';
import { settings } from './state';

// Rename, the Tools tab's group: the panel asks for the channel's uploads (rename:list), renders
// the new titles itself (lib/rename-titles.ts), and sends the ticked ones (rename:apply). This tab
// checks the request's shape and starts the run (claims.ts startRenameRun); each video's title is
// checked on its own edit page before it changes, so nothing is re-read here.
const MAX_ITEMS = 20_000; // listForRename reads at most 400 pages of 50
const readFailed = () => L('อ่านรายการคลิปของช่องไม่ได้ ลองใหม่อีกครั้ง', "Couldn't read the channel's videos, try again");
const malformed = () => L('คำขอเปลี่ยนชื่อผิดรูปแบบ', 'Malformed rename request');

export async function renameList(): Promise<RenameList> {
  const rows = await listForRename().catch((e) => { console.warn('[ytup] rename read', e); return null; });
  if (!rows) return { error: readFailed() };
  return { rows, env: { year: String(settings.year || new Date().getFullYear()), producer: settings.producer || channelName() } };
}

type Item = { videoId: string; from: string; to: string };
const okTitle = (t: string) => !!t.trim() && t.length <= TITLE_MAX && !/[<>{}]/.test(t);
const isItem = (x: unknown): x is Item => {
  const v = x as Item;
  return !!v && typeof v === 'object' && typeof v.videoId === 'string' && !!v.videoId && typeof v.from === 'string' && typeof v.to === 'string' && okTitle(v.to);
};

export async function renameApply(d: unknown): Promise<RenameResult> {
  const v = d as { items?: unknown; restore?: unknown } | null;
  const items = v && typeof v === 'object' && Array.isArray(v.items) ? v.items : [];
  if (!items.length || items.length > MAX_ITEMS || !items.every(isItem) || new Set(items.map((x) => x.videoId)).size !== items.length) {
    return { error: malformed() };
  }
  const list = items.map(({ videoId, from, to }) => ({ videoId, from, to }));
  const refused = await startRenameRun(list, v!.restore === true);
  return refused ? { error: refused } : { started: list.length };
}
