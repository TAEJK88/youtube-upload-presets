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
// Studio keeps a title with its spaces tidied; the run compares with what Studio keeps.
const tidy = (t: string) => t.replace(/\s+/g, ' ').trim();
// A new title never holds pattern syntax ({ }); an old one given back by Restore may.
const okTitle = (t: string, restore: boolean) => !!tidy(t) && tidy(t).length <= TITLE_MAX && !/[<>]/.test(t) && (restore || !/[{}]/.test(t));
const isItem = (restore: boolean) => (x: unknown): x is Item => {
  const v = x as Item;
  return !!v && typeof v === 'object' && typeof v.videoId === 'string' && !!v.videoId && typeof v.from === 'string' && typeof v.to === 'string' && okTitle(v.to, restore);
};

export async function renameApply(d: unknown): Promise<RenameResult> {
  const v = d as { items?: unknown; restore?: unknown } | null;
  const items = v && typeof v === 'object' && Array.isArray(v.items) ? v.items : [];
  const restore = !!v && v.restore === true;
  if (!items.length || items.length > MAX_ITEMS || !items.every(isItem(restore)) || new Set(items.map((x) => x.videoId)).size !== items.length) {
    return { error: malformed() };
  }
  const list = items.map(({ videoId, from, to }) => ({ videoId, from, to: tidy(to) }));
  const refused = await startRenameRun(list, restore);
  return refused ? { error: refused } : { started: list.length };
}
