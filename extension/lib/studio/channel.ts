import { L } from '../i18n';
import { buildVars as buildVarsWith, type BuildOpts, type Vars } from '../template';
import { SEL } from './sel';
import { load, settings } from './state';

// ytcfg lives in the page's MAIN world. The content script copies what the page code needs into
// `cfg` (refreshCfg) so getChannel() stays synchronous, as in the userscript: CHANNEL_ID for
// getChannel(), and INNERTUBE_CONTEXT, which the copyright module checks to know Studio has
// loaded (ycfg('INNERTUBE_CONTEXT'), user.js 4737 / 4763 / 6316).
export const CFG_KEYS = ['CHANNEL_ID', 'INNERTUBE_CONTEXT'];
const cfg: Record<string, unknown> = {};
const mainWorld: { ytcfg?: { get(key: string): string | undefined } } = { ytcfg: { get: (key) => cfg[key] as string | undefined } };
export async function refreshCfg(read: (keys: string[]) => Promise<Record<string, unknown>>): Promise<void> {
  try {
    Object.assign(cfg, await read(CFG_KEYS));
  } catch (e) {
    console.warn('[ytup] ytcfg', e);
  }
}

// ycfg(key) as last copied (refreshCfg), for the copyright module.
export const cachedCfg = (key: string): unknown => cfg[key];

// Tests only: forget what refreshCfg() cached.
export function resetCfg(): void {
  for (const k of Object.keys(cfg)) delete cfg[k];
}

export interface Channel { id: string; name: string; avatar: string; handle: string }

// ===== ช่องที่กำลังใช้งาน (กันอัปผิดช่อง) =====
function getChannel(): Channel {
  const W = mainWorld;
  const id = (location.pathname.match(/\/channel\/(UC[\w-]{10,})/) || [])[1] || (W.ytcfg && W.ytcfg.get('CHANNEL_ID')) || '';
  // On /video/<id>/… or /playlist/<id>/…, the navigation drawer's #entity-name is the video or
  // playlist title ("Your video"), not the channel name — fall back to what we already know for id.
  if (/^\/(video|playlist)\//.test(location.pathname)) {
    const saved = id ? load<Channel[]>('channels', []).find((x) => x.id === id) : undefined;
    const topAvatar = document.querySelector<HTMLImageElement>('#avatar-btn img');
    return {
      id,
      name: saved?.name || '',
      avatar: saved?.avatar || (topAvatar && topAvatar.src ? topAvatar.src : ''),
      handle: saved?.handle || '',
    };
  }
  const nameEl = document.querySelector(SEL.channelName);
  const imgEl = document.querySelector<HTMLImageElement>(
    SEL.channelAvatar
  );
  // @handle: หน้าสลับช่องไม่มี UC id ในแถว ต้องใช้ handle เทียบ (ไม่เจอ แผงจะไปหา handle จากหน้าช่องเอง ไม่เทียบด้วยชื่อ)
  const hBox = document.querySelector(SEL.channelHandleBox);
  const handle = ((hBox && hBox.textContent) || '').match(/@[a-z0-9._-]+/i);
  return { id, name: nameEl ? nameEl.textContent.trim() : '', avatar: imgEl && imgEl.src ? imgEl.src : '', handle: handle ? handle[0] : '' };
}
const chanLabel = (c: Channel) => c.name || c.id || L('ไม่ทราบช่อง', 'Unknown channel');
// คืนค่า '' ถ้าอัปได้ หรือข้อความเตือนถ้าไม่ตรงกับช่องที่ล็อกไว้
function channelProblem() {
  const lock = settings.lockChannel;
  if (!lock) return '';
  const cur = getChannel();
  if (!cur.id) return L(`ตรวจไม่พบช่องปัจจุบัน (ล็อกไว้ที่ "${lock.name}")`, `Could not detect the current channel (locked to "${lock.name}")`);
  return cur.id === lock.id ? '' : L(`ตอนนี้อยู่ช่อง "${chanLabel(cur)}" แต่ล็อกไว้ที่ "${lock.name}"`, `Currently on channel "${chanLabel(cur)}" but locked to "${lock.name}"`);
}

// The userscript's buildVars() read the settings and the current channel itself; the
// template module takes them as env.
export const buildVars = (rawName: unknown, n: number | string, txt?: unknown, opt?: BuildOpts): Vars =>
  buildVarsWith(rawName, n, txt, opt, { year: settings.year, producer: settings.producer, channelName: getChannel().name });

export { chanLabel, channelProblem, getChannel };
