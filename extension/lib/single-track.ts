import { DESC_MAX, TITLE_MAX, VISIBILITIES, type Visibility } from './constants';
import { L } from './i18n';
import type { Settings } from './settings';
import { clean, render, renderTags, type Vars } from './template';

// Single track: one song per video, uploaded without a preset. The title is the video's file
// name in title case, the description comes from a template the user picks, tags and visibility
// are the single-track ones, and the .txt (a tracklist) is not used, so neither are the chapter
// and claimed-song checks that read it. A video shorter than singleMaxMin minutes is a single
// track by itself (singleAuto); a queue card can say otherwise either way (QueueItem.single).

export interface SingleTemplate { id: string; label: string; description: string }
export interface SingleCfg {
  auto: boolean;
  maxMin: number;
  tags: string[];
  visibility: Visibility;
  templates: SingleTemplate[];
  templateId: string; // the template a single track gets unless its card picks another
  titleEnd: string; // added after the song name in the title, e.g. "(Official Music)"; '' = none
}
// What a video uploads with (a preset's or a single track's).
export interface UploadMeta { title: string; description: string; tags: string[]; visibility: Visibility }

export const SINGLE_MAX_MIN_DEFAULT = 20;
const SINGLE_MAX_MIN_LIMIT = 600;
const TEMPLATES_MAX = 50;
export const TEMPLATE_LABEL_MAX = 60;
export const TITLE_END_DEFAULT = '(Official Music)';
export const TITLE_END_MAX = 40;
export const DEFAULT_TEMPLATE_ID = 'single-basic';
// A function, as defaultPresets(): the label is in the language known when it is called.
export const defaultSingleTemplates = (): SingleTemplate[] => [
  { id: DEFAULT_TEMPLATE_ID, label: L('พื้นฐาน', 'Basic'), description: '{name}[[\n\nProd. by {producer}]]' },
];

// ---- Title case ----
// Small words stay lower case inside a part of the title; credits stay lower case after the
// first word. A part starts the title, follows a lone dash, bar or a colon, or opens a bracket.
const SMALL = new Set(['a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'in', 'nor', 'of', 'on', 'or', 'the', 'to', 'vs', 'via']);
const CREDIT = new Set(['feat', 'ft', 'x']);
const bare = (w: string) => w.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
// Upper-cases the first letter when the word starts with one (after leading punctuation):
// "2am" stays, "(love" becomes "(Love". Letters without case (Thai) are unchanged.
const capFirst = (w: string) => w.replace(/^([^\p{L}\p{N}]*)(\p{L})/u, (_, lead: string, c: string) => lead + c.toUpperCase());

// A name typed in one case (all lower, all caps) is rewritten; a mixed-case one keeps its inner
// capitals (SZA, McQueen) and only gets its first letters raised.
export function titleCase(text: string): string {
  const mixed = /\p{Lu}/u.test(text) && /\p{Ll}/u.test(text);
  let partStart = true;
  return text.trim().split(/\s+/).filter(Boolean).map((word, i) => {
    const key = bare(word);
    const start = partStart || /^[([{]/.test(word);
    partStart = /^[-–—|:]+$/.test(word) || /[:|]$/.test(word);
    const w = mixed ? word : word.toLowerCase();
    if ((i > 0 && CREDIT.has(key)) || (!start && SMALL.has(key))) return w.toLowerCase();
    return w.split('-').map(capFirst).join('-');
  }).join(' ');
}

// ---- Settings, cleaned ----
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
function cleanMaxMin(v: unknown): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, SINGLE_MAX_MIN_LIMIT) : SINGLE_MAX_MIN_DEFAULT;
}
const cleanTags = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((t): t is string => typeof t === 'string').map((t) => t.trim()).filter(Boolean) : [];
const cleanVisibility = (v: unknown): Visibility => (VISIBILITIES.includes(v as Visibility) ? (v as Visibility) : 'PRIVATE');
const cleanTitleEnd = (v: unknown): string => (typeof v === 'string' ? clean(v).trim().slice(0, TITLE_END_MAX) : TITLE_END_DEFAULT);
function cleanTemplates(v: unknown): SingleTemplate[] {
  const seen = new Set<string>();
  const out: SingleTemplate[] = [];
  for (const t of Array.isArray(v) ? v : []) {
    if (out.length >= TEMPLATES_MAX) break;
    if (!isObj(t) || typeof t.id !== 'string' || !t.id || seen.has(t.id)) continue;
    seen.add(t.id);
    const label = typeof t.label === 'string' ? t.label.slice(0, TEMPLATE_LABEL_MAX) : '';
    const description = typeof t.description === 'string' ? t.description.slice(0, DESC_MAX) : '';
    out.push({ id: t.id, label, description });
  }
  return out.length ? out : defaultSingleTemplates();
}

// The single-track keys of a settings patch or backup, cleaned (only the ones it has): the
// payload crosses a message boundary or comes from a file. The type checks there already hold
// singleAuto and singleTemplateId to their defaults' types.
const CLEANERS: Record<string, (v: unknown) => unknown> = {
  singleMaxMin: cleanMaxMin,
  singleTags: cleanTags,
  singleVisibility: cleanVisibility,
  singleTemplates: cleanTemplates,
  singleTitleEnd: cleanTitleEnd,
};
export function cleanSingleKeys<T extends object>(s: T): T {
  const out = { ...s } as Record<string, unknown>;
  for (const [k, fn] of Object.entries(CLEANERS)) if (Object.hasOwn(s, k)) out[k] = fn(out[k]);
  return out as T;
}

export function singleCfg(s: Partial<Settings>): SingleCfg {
  const templates = cleanTemplates(s.singleTemplates);
  const id = s.singleTemplateId;
  return {
    auto: typeof s.singleAuto === 'boolean' ? s.singleAuto : true,
    maxMin: cleanMaxMin(s.singleMaxMin),
    tags: cleanTags(s.singleTags),
    visibility: cleanVisibility(s.singleVisibility),
    templates,
    templateId: templates.some((t) => t.id === id) ? id! : templates[0]!.id,
    titleEnd: cleanTitleEnd(s.singleTitleEnd),
  };
}

// ---- Deciding and filling ----
// The card's switch wins; otherwise the length decides, once it is known (0 = not read yet,
// or unreadable: the video stays on its preset).
export function isSingleItem(it: { single?: boolean; duration: number }, cfg: SingleCfg): boolean {
  if (typeof it.single === 'boolean') return it.single;
  return cfg.auto && it.duration > 0 && it.duration < cfg.maxMin * 60;
}

export const templateOf = (cfg: SingleCfg, id?: string): SingleTemplate =>
  cfg.templates.find((t) => t.id === id) ?? cfg.templates.find((t) => t.id === cfg.templateId) ?? cfg.templates[0]!;

// The song: the file name (no extension, underscores as spaces) in title case.
export const songName = (filename: string): string => clean(titleCase(filename.replace(/_+/g, ' ')));

// `s` cut to `max` characters at a word boundary when the cut falls inside a word (one long
// word is cut where it must be).
function cutWords(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return (space > 0 && s[max] !== ' ' ? cut.slice(0, space) : cut).trimEnd();
}

// The song name and the ending, within YouTube's title limit: a long name is cut, never the
// ending. A name that already ends with the ending (any case) does not get it twice.
export function singleTitle(name: string, end: string): string {
  if (!end || name.toLowerCase().endsWith(end.toLowerCase())) return cutWords(name, TITLE_MAX);
  return [cutWords(name, Math.max(0, TITLE_MAX - end.length - 1)), end].filter(Boolean).join(' ');
}

// What a single track uploads with. {name} in the template and tags is the song name (the
// title without its ending); the tracklist variables are empty, as the .txt is not used,
// and so is {n} (no EP number).
export function singleMeta(vars: Vars, cfg: SingleCfg, templateId?: string): UploadMeta {
  const name = songName(vars.filename);
  const title = singleTitle(name, cfg.titleEnd);
  const v = { ...vars, name, n: '', txt: '', track1: '', trackcount: '' };
  const description = clean(render(templateOf(cfg, templateId).description, v).trim()).slice(0, DESC_MAX);
  return { title, description, tags: renderTags({ tags: cfg.tags }, v), visibility: cfg.visibility };
}
