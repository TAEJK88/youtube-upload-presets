import type { ResultEntry } from './claims/types';
import { COLLAB_LINK, type InviteAccepted } from './invite-keys';
import { inviteWaits } from './panel/collab-pending';

// The other side of lib/panel/collab-pending.ts: on an invited channel, which channels invited it
// and the videos it has not accepted yet, from what each inviting channel's Collab runs stored.
export interface InviterData { id: string; name: string; links: Record<string, string>; results: Record<string, ResultEntry> }
export interface WaitingInvites {
  inviter: string; name: string; link: string; videoIds: string[];
  newest: number; // when the last of them was invited
}

export function waitingInvites(me: string, from: InviterData[], accepted: InviteAccepted): WaitingInvites[] {
  return from.flatMap(({ id, name, links, results }) => {
    const mine = Object.entries(links).filter(([, link]) => {
      const m = String(link).match(COLLAB_LINK);
      return m?.[1] === me && m[2] === id;
    });
    if (!mine.length) return [];
    const handles = new Set(mine.map(([h]) => h.toLowerCase()));
    const waiting = Object.entries(results).filter(([videoId, res]) =>
      inviteWaits(id, videoId, res, Object.fromEntries(mine), accepted).some((w) => handles.has(w.handle.toLowerCase()) && !w.accepted));
    if (!waiting.length) return [];
    return [{
      inviter: id, name, link: mine[0]![1], videoIds: waiting.map(([v]) => v),
      newest: Math.max(...waiting.map(([, r]) => Date.parse(r.date) || 0)),
    }];
  });
}
