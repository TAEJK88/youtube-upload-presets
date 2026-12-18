import { TITLE_MAX } from './constants';
import { L } from './i18n';
import { renderTitle, seededRand } from './template';

// Rename (Tools tab): new titles for a channel's uploads, drawn from the person's own patterns.
// Each video draws one pattern line, then one option from every `{a|b|c}` spot in it, then the
// variables fill in as in preset titles. Every draw comes from a seed (video id, the pattern set's
// revision, the video's re-roll count), so the preview and the title applied are the same.
export interface RenameRow { videoId: string; title: string; views: number; at: number; artists: string[]; track1: string; trackcount: string }
export interface RenameEnv { year: string; producer: string }
// Stored at renameSet:<channel>. `rev` goes up every time the lines change; `rolls` counts re-rolls per video.
export interface RenameSet { lines: string[]; rev: number; rolls: Record<string, number> }
export interface Proposal { videoId: string; from: string; to: string; same: boolean; dup: boolean; broken: boolean }

// Videos already uploaded have no file name: name, filename, bpm, n and date are always empty.
export const RENAME_VARS: readonly string[] = ['title', 'artists', 'track1', 'trackcount', 'year', 'producer', 'name', 'filename', 'bpm', 'n', 'date'];
export const ARTIST_MAX = 4;
const TRIES = 8;

const SPIN = /\{([^{}]*\|[^{}]*)\}/g;
export const resolveSpins = (line: string, rand: () => number): string =>
  line.replace(SPIN, (_, inner: string) => {
    const opts = inner.split('|').map((o) => o.trim());
    return opts[Math.floor(rand() * opts.length)] ?? '';
  });

const usable = (lines: string[]) => lines.map((l) => String(l).trim()).filter(Boolean);

function cutWords(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const sp = cut.lastIndexOf(' ');
  return (sp > 0 ? cut.slice(0, sp) : cut).trim();
}

export function drawTitle(row: RenameRow, lines: string[], env: RenameEnv, seed: string): string {
  const ls = usable(lines);
  if (!ls.length) return '';
  const rand = seededRand(seed);
  const line = resolveSpins(ls[Math.floor(rand() * ls.length)]!, rand);
  const artists = row.artists.slice(0, ARTIST_MAX);
  const vars = (n: number) => ({
    title: row.title, artists: artists.slice(0, n).join(', '), track1: row.track1, trackcount: row.trackcount,
    year: env.year, producer: env.producer, name: '', filename: '', bpm: '', n: '', date: '',
  });
  let t = renderTitle(line, vars(artists.length));
  for (let k = artists.length - 1; t.length > TITLE_MAX && k >= 1; k--) t = renderTitle(line, vars(k));
  return cutWords(t, TITLE_MAX);
}

const isBroken = (t: string) => /[{}]|\[\[|\]\]/.test(t);

export function proposeTitles(rows: RenameRow[], set: RenameSet, env: RenameEnv): Proposal[] {
  if (!usable(set.lines).length) return [];
  const taken = new Map<string, number>(); // lower-case title -> how many current titles hold it
  for (const r of rows) taken.set(r.title.toLowerCase(), (taken.get(r.title.toLowerCase()) ?? 0) + 1);
  const proposed = new Set<string>();
  return rows.map((r) => {
    const own = r.title.toLowerCase();
    const clash = (t: string) => {
      const k = t.toLowerCase();
      return proposed.has(k) || (taken.get(k) ?? 0) > (k === own ? 1 : 0);
    };
    const base = `${r.videoId}|${set.rev}|${set.rolls[r.videoId] ?? 0}`;
    const first = drawTitle(r, set.lines, env, base);
    let to = first, dup = clash(first);
    for (let k = 1; dup && k < TRIES; k++) {
      const t = drawTitle(r, set.lines, env, `${base}|${k}`);
      if (!clash(t)) { to = t; dup = false; }
    }
    proposed.add(to.toLowerCase());
    return { videoId: r.videoId, from: r.title, to, same: to === r.title, dup, broken: isBroken(to) };
  });
}

export function patternProblems(lines: string[]): string[] {
  const out: string[] = [];
  usable(lines).forEach((line, i) => {
    const at = L(`บรรทัด ${i + 1}`, `Line ${i + 1}`);
    const noSpins = line.replace(SPIN, '');
    for (const m of noSpins.matchAll(/\{(\w+)\}/g)) {
      if (!RENAME_VARS.includes(m[1]!)) out.push(L(`${at}: ไม่รู้จักตัวแปร {${m[1]}}`, `${at}: unknown variable {${m[1]}}`));
    }
    const braces = noSpins.replace(/\{\w+\}/g, '');
    if (/[{}]/.test(braces)) out.push(L(`${at}: วงเล็บปีกกา { } ไม่ครบคู่`, `${at}: a { or } has no partner`));
    const open = (line.match(/\[\[/g) || []).length, close = (line.match(/\]\]/g) || []).length;
    if (open !== close) out.push(L(`${at}: [[ ]] ไม่ครบคู่`, `${at}: a [[ or ]] has no partner`));
  });
  return out;
}
