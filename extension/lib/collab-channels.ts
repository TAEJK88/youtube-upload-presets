import { normText, parseHandles } from './collab';

// The Collab list's saved channels (chips). Handles are not case sensitive; the first spelling stays.
export const COLLAB_MAX = 10; // YouTube takes 10 collaborators a video (inviteCollaborators stops there too)

const uniq = (list: string[]): string[] => {
  const seen = new Set<string>();
  return list.filter((h) => {
    const k = h.toLowerCase();
    return !seen.has(k) && !!seen.add(k);
  });
};
export const hasHandle = (list: string[], h: string): boolean => list.some((x) => x.toLowerCase() === h.toLowerCase());
export const withoutHandle = (list: string[], h: string): string[] => list.filter((x) => x.toLowerCase() !== h.toLowerCase());
export const mergeHandles = (...lists: string[][]): string[] => uniq(lists.flat());

// What was typed or pasted, as handles; `bad`: the pieces that can't be one (a link, a name too long).
export function typedHandles(text: string): { handles: string[]; bad: string[] } {
  const all = parseHandles(text);
  const ok = (h: string) => h.length <= 100 && !/[/:?#]/.test(h);
  return { handles: uniq(all.filter(ok)), bad: all.filter((h) => !ok(h)) };
}

// The first list, from what older versions stored: the box's handles, then every channel's invite links.
export function seedChannels(stored: Record<string, unknown>): string[] {
  const linked = Object.entries(stored)
    .filter(([k, v]) => k.startsWith('collabLinks:') && !!v && typeof v === 'object')
    .flatMap(([, v]) => Object.keys(v as object));
  return uniq([...parseHandles(stored.collabHandles), ...linked].map(normText).filter((h) => h.length > 1 && h.startsWith('@')));
}
