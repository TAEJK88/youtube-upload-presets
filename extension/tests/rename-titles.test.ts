import { describe, expect, it } from 'vitest';
import { pickArtists, seededRand } from '../lib/template';
import { drawTitle, patternProblems, proposeTitles, resolveSpins, type RenameRow, type RenameSet } from '../lib/rename-titles';

const env = { year: '2026', producer: 'ThaiBeats' };
const row = (videoId: string, title = 'Old', extra: Partial<RenameRow> = {}): RenameRow =>
  ({ videoId, title, views: 0, at: 0, artists: [], track1: '', trackcount: '', ...extra });
const set = (lines: string[], rev = 0, rolls: Record<string, number> = {}): RenameSet => ({ lines, rev, rolls });

describe('seededRand', () => {
  it('gives the same sequence for the same seed', () => {
    const a = seededRand('x'), b = seededRand('x');
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
  it('leaves pickArtists as it was', () => {
    expect(pickArtists(['A', 'B', 'C', 'D', 'E', 'F'], 'clip|7')).toEqual(['F', 'A', 'E', 'C', 'B', 'D']);
  });
});

describe('resolveSpins', () => {
  it('draws one option per spot', () => {
    expect(resolveSpins('{Chill|Smooth} Mix', () => 0)).toBe('Chill Mix');
    expect(resolveSpins('{Chill|Smooth} Mix', () => 0.99)).toBe('Smooth Mix');
  });
  it('leaves variables and broken spots alone', () => {
    expect(resolveSpins('{artists} Mix', () => 0)).toBe('{artists} Mix');
    expect(resolveSpins('{a|b', () => 0)).toBe('{a|b');
  });
});

describe('drawTitle', () => {
  const lines = ['{title} | {Chill|Dark} R&B[[ ({trackcount} Songs)]] {year}'];
  it('fills variables, drops empty [[ ]], and is fixed per seed', () => {
    const t = drawTitle(row('v1'), lines, env, 'v1|0|0');
    expect(['Old | Chill R&B 2026', 'Old | Dark R&B 2026']).toContain(t);
    expect(drawTitle(row('v1'), lines, env, 'v1|0|0')).toBe(t);
  });
  it('drops artists until the title fits in 100 characters', () => {
    const artists = Array.from({ length: 6 }, (_, i) => `Artist Number ${i} With A Long Name`.padEnd(30, 'x'));
    const t = drawTitle(row('v1', 'Old', { artists }), ['{artists} | R&B Playlist'], env, 's');
    expect(t.length).toBeLessThanOrEqual(100);
    expect(t.split(', ').length).toBeLessThan(4);
  });
});

describe('proposeTitles', () => {
  it('flags a title it cannot keep apart from another', () => {
    const p = proposeTitles([row('a', 'x1'), row('b', 'x2'), row('c', 'x3')], set(['Mix']), env);
    expect(p.map((x) => [x.to, x.dup])).toEqual([['Mix', false], ['Mix', true], ['Mix', true]]);
  });
  it('keeps titles apart when the spots allow it', () => {
    const p = proposeTitles([row('a', 'x1'), row('b', 'x2'), row('c', 'x3')], set(['{A|B|C|D|E|F|G|H}']), env);
    expect(new Set(p.map((x) => x.to)).size).toBe(3);
    expect(p.every((x) => !x.dup)).toBe(true);
  });
  it('marks a video whose title would not change', () => {
    expect(proposeTitles([row('a', 'Mix')], set(['Mix']), env)[0]).toMatchObject({ same: true, from: 'Mix', to: 'Mix' });
  });
  it('proposes nothing from blank patterns', () => {
    expect(proposeTitles([row('a')], set(['', '  ']), env)).toEqual([]);
  });
  it('a new revision or a re-roll changes the draw', () => {
    const lines = Array.from({ length: 40 }, (_, i) => `Title ${i}`);
    const base = proposeTitles([row('a')], set(lines), env)[0]!.to;
    const revs = Array.from({ length: 5 }, (_, r) => proposeTitles([row('a')], set(lines, r + 1), env)[0]!.to);
    const rolls = Array.from({ length: 5 }, (_, r) => proposeTitles([row('a')], set(lines, 0, { a: r + 1 }), env)[0]!.to);
    expect(revs.some((t) => t !== base)).toBe(true);
    expect(rolls.some((t) => t !== base)).toBe(true);
  });
  it('marks a title still holding pattern syntax as broken', () => {
    expect(proposeTitles([row('a')], set(['{a|b Mix']), env)[0]!.broken).toBe(true);
  });
});

describe('patternProblems', () => {
  it('names each kind of typo', () => {
    expect(patternProblems(['{artsts} Mix', '{a|b', '[[x'])).toHaveLength(3);
  });
  it('accepts variables and spots', () => {
    expect(patternProblems(['{title} {A|B}', '[[ {artists}]]'])).toEqual([]);
  });
});
