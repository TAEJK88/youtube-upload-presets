import { describe, expect, it } from 'vitest';
import { DESC_MAX, TITLE_MAX } from '../lib/constants';
import { defaultSettings } from '../lib/settings';
import { cleanSingleKeys, isSingleItem, singleCfg, singleMeta, SINGLE_MAX_MIN_DEFAULT, titleCase } from '../lib/single-track';
import { buildVars } from '../lib/template';

const env = { year: '2026', producer: 'BLXD', channelName: 'Chan' };
const vars = (file: string) => buildVars(file, 1, '', {}, env);

describe('titleCase', () => {
  it('capitalises every word of an all-lower-case name', () => {
    expect(titleCase('midnight drive')).toBe('Midnight Drive');
  });
  it('turns an all-caps name into title case', () => {
    expect(titleCase('MIDNIGHT DRIVE')).toBe('Midnight Drive');
  });
  it('keeps the inner capitals of a mixed-case name (acronyms, names)', () => {
    expect(titleCase('love me like SZA')).toBe('Love Me Like SZA');
    expect(titleCase('McQueen blues')).toBe('McQueen Blues');
  });
  it('leaves small words lower case except at the start of the title or of a part', () => {
    expect(titleCase('the end of the road')).toBe('The End of the Road');
    expect(titleCase('road trip - in the night')).toBe('Road Trip - In the Night');
  });
  it('keeps feat. / ft. / x lower case, as credits are written', () => {
    expect(titleCase('slow down (feat. sza)')).toBe('Slow Down (feat. Sza)');
    expect(titleCase('blxd x kehlani ft. summer')).toBe('Blxd x Kehlani ft. Summer');
  });
  it('capitalises each part of a hyphenated word and not after an apostrophe', () => {
    expect(titleCase("don't stop lo-fi")).toBe("Don't Stop Lo-Fi");
  });
  it('leaves a word that starts with a digit as it is', () => {
    expect(titleCase('2am vibes 140bpm')).toBe('2am Vibes 140bpm');
  });
  it('leaves Thai text unchanged and tidies spaces', () => {
    expect(titleCase('  เพลง   รัก  ')).toBe('เพลง รัก');
  });
});

describe('singleCfg', () => {
  it('has defaults: on, 20 minutes, private, one template', () => {
    const c = singleCfg(defaultSettings());
    expect(c.auto).toBe(true);
    expect(c.maxMin).toBe(SINGLE_MAX_MIN_DEFAULT);
    expect(SINGLE_MAX_MIN_DEFAULT).toBe(20);
    expect(c.visibility).toBe('PRIVATE');
    expect(c.tags).toEqual([]);
    expect(c.titleEnd).toBe('(Official Music)');
    expect(c.templates.length).toBe(1);
    expect(c.templateId).toBe(c.templates[0]!.id);
  });
  it('drops malformed values (a backup or patch from elsewhere) instead of using them', () => {
    const c = singleCfg({
      singleAuto: false, singleMaxMin: -3, singleVisibility: 'SECRET' as never, singleTags: ['a', 3, ' ', 'b'] as never,
      singleTemplates: [{ id: 'x', label: 'X', description: 'd' }, { id: 'x', label: 'dup', description: '' }, 'junk', { id: '', label: 'no id', description: '' }] as never,
      singleTemplateId: 'missing',
    });
    expect(c.auto).toBe(false);
    expect(c.maxMin).toBe(SINGLE_MAX_MIN_DEFAULT);
    expect(c.visibility).toBe('PRIVATE');
    expect(c.tags).toEqual(['a', 'b']);
    expect(c.templates).toEqual([{ id: 'x', label: 'X', description: 'd' }]);
    expect(c.templateId).toBe('x');
  });
  it('keeps a whole number of minutes within range', () => {
    expect(singleCfg({ singleMaxMin: 12.6 }).maxMin).toBe(13);
    expect(singleCfg({ singleMaxMin: 99999 }).maxMin).toBe(600);
  });
  it('falls back to the default template when the list is empty', () => {
    expect(singleCfg({ singleTemplates: [] }).templates.length).toBe(1);
  });
});

describe('cleanSingleKeys', () => {
  it('cleans only the single-track keys the object has', () => {
    const out = cleanSingleKeys({ delay: 3, singleMaxMin: 0, singleTags: ['x', 1] } as never) as Record<string, unknown>;
    expect(out).toEqual({ delay: 3, singleMaxMin: SINGLE_MAX_MIN_DEFAULT, singleTags: ['x'] });
  });
  it('keeps the title ending short, trimmed and without < >', () => {
    expect(cleanSingleKeys({ singleTitleEnd: '  <(Official Audio)>  ' } as never)).toEqual({ singleTitleEnd: '(Official Audio)' });
    expect((cleanSingleKeys({ singleTitleEnd: 'x'.repeat(80) } as never) as { singleTitleEnd: string }).singleTitleEnd.length).toBe(40);
    expect(cleanSingleKeys({ singleTitleEnd: '' } as never)).toEqual({ singleTitleEnd: '' });
  });
});

describe('isSingleItem', () => {
  const cfg = singleCfg(defaultSettings());
  it('takes a video shorter than the limit as a single track', () => {
    expect(isSingleItem({ duration: 19 * 60 + 59 }, cfg)).toBe(true);
  });
  it('takes a video of the limit or longer as a mix', () => {
    expect(isSingleItem({ duration: 20 * 60 }, cfg)).toBe(false);
  });
  it('waits for the length: an unknown length is not a single track', () => {
    expect(isSingleItem({ duration: 0 }, cfg)).toBe(false);
  });
  it('follows the card switch over the length', () => {
    expect(isSingleItem({ duration: 3600, single: true }, cfg)).toBe(true);
    expect(isSingleItem({ duration: 60, single: false }, cfg)).toBe(false);
  });
  it('does not decide by length when automatic detection is off', () => {
    expect(isSingleItem({ duration: 60 }, { ...cfg, auto: false })).toBe(false);
  });
});

describe('singleMeta', () => {
  const cfg = {
    ...singleCfg(defaultSettings()),
    tags: ['{name}', 'beat, instrumental'],
    visibility: 'UNLISTED' as const,
    templates: [
      { id: 'a', label: 'A', description: '{name}\nProd. by {producer}' },
      { id: 'b', label: 'B', description: 'Second: {name}[[ · {bpm} BPM]]' },
    ],
    templateId: 'a',
  };
  it('titles the video with its file name in title case, extension and underscores gone, plus the ending', () => {
    expect(singleMeta(vars('midnight_drive.mp4'), cfg).title).toBe('Midnight Drive (Official Music)');
  });
  it('adds no ending when it is blank, and none twice when the file name already has it', () => {
    expect(singleMeta(vars('midnight drive.mp4'), { ...cfg, titleEnd: '' }).title).toBe('Midnight Drive');
    expect(singleMeta(vars('midnight drive (official music).mp4'), cfg).title).toBe('Midnight Drive (Official Music)');
    expect(singleMeta(vars('song.mp4'), { ...cfg, titleEnd: '[Official Audio]' }).title).toBe('Song [Official Audio]');
  });
  it('cuts a long name, not the ending, to fit the 100-character title', () => {
    const t = singleMeta(vars(`${'word '.repeat(30)}.mp4`), cfg).title;
    expect(t.length).toBeLessThanOrEqual(TITLE_MAX);
    expect(t.endsWith('Word (Official Music)')).toBe(true);
  });
  it('{name} in the description and tags is the song name, without the ending', () => {
    const m = singleMeta(vars('midnight drive.mp4'), { ...cfg, tags: ['{name}'] });
    expect(m.description).toBe('Midnight Drive\nProd. by BLXD');
    expect(m.tags).toEqual(['Midnight Drive']);
  });
  it('fills the chosen template, {name} being the title', () => {
    expect(singleMeta(vars('midnight drive.mp4'), cfg).description).toBe('Midnight Drive\nProd. by BLXD');
    expect(singleMeta(vars('midnight drive 140bpm.mp4'), cfg, 'b').description).toBe('Second: Midnight Drive 140bpm · 140 BPM');
  });
  it('has no {n}: a single track takes no EP number, so [[ ... {n} ]] parts drop', () => {
    const withN = { ...cfg, templates: [{ id: 'a', label: 'A', description: '{name}[[ · EP {n}]]' }] };
    expect(singleMeta(vars('x.mp4'), withN).description).toBe('X');
  });
  it('uses the default template when the item names one that is gone', () => {
    expect(singleMeta(vars('x.mp4'), cfg, 'gone').description).toBe('X\nProd. by BLXD');
  });
  it('never adds the .txt to the description', () => {
    const v = buildVars('song.mp4', 1, '00:00 A - B\n03:00 C - D', {}, env);
    expect(singleMeta(v, cfg).description).not.toContain('00:00');
  });
  it('renders the single-track tags and visibility', () => {
    const m = singleMeta(vars('midnight drive.mp4'), cfg);
    expect(m.tags).toEqual(['Midnight Drive', 'beat', 'instrumental']);
    expect(m.visibility).toBe('UNLISTED');
  });
  it('keeps YouTube limits: no < >, title and description cut to size', () => {
    const long = 'a'.repeat(150);
    const m = singleMeta(vars(`<${long}>.mp4`), { ...cfg, titleEnd: '', templates: [{ id: 'a', label: 'A', description: 'x'.repeat(DESC_MAX + 10) }] });
    expect(m.title.length).toBe(TITLE_MAX);
    expect(m.title).not.toMatch(/[<>]/);
    expect(m.description.length).toBe(DESC_MAX);
  });
});
