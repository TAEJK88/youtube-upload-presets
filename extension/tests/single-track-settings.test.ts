import { beforeEach, describe, expect, it } from 'vitest';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { applyBackup, buildBackup, parseBackup } from '../lib/backup';
import { toPanelData } from '../lib/panel/data';
import type { Preset } from '../lib/presets';
import { defaultSettings, mergeSettings } from '../lib/settings';
import { SINGLE_MAX_MIN_DEFAULT } from '../lib/single-track';
import { patchStore } from '../lib/store-writer';

beforeEach(() => fakeBrowser.reset());

// The single-track settings travel the same roads as every setting: the background's patch,
// a backup file, settings stored before they existed.
describe('single-track settings', () => {
  it('settings stored before they existed get the defaults, on the page and in the panel', () => {
    const old = { delay: 7 };
    const want = { singleAuto: true, singleMaxMin: SINGLE_MAX_MIN_DEFAULT, singleVisibility: 'PRIVATE', singleTags: [] };
    expect(mergeSettings(old as never)).toMatchObject(want);
    expect(toPanelData({ settings: old }).settings).toMatchObject(want);
  });

  it('the single writer stores them cleaned and refuses another type', async () => {
    await patchStore({
      key: 'settings',
      patch: { singleMaxMin: -5, singleVisibility: 'SECRET' as never, singleTags: ['beat', 7 as never], singleTemplates: [{ id: 't', label: 'T', description: '{name}' }, 'junk' as never] },
    });
    expect((await browser.storage.local.get('settings')).settings).toMatchObject({
      singleMaxMin: SINGLE_MAX_MIN_DEFAULT, singleVisibility: 'PRIVATE', singleTags: ['beat'], singleTemplates: [{ id: 't', label: 'T', description: '{name}' }],
    });
    await patchStore({ key: 'settings', patch: { singleAuto: 'yes' as never } });
    expect((await browser.storage.local.get('settings')).settings).not.toHaveProperty('singleAuto');
  });

  const preset: Preset = { id: 'mine', label: 'Mine', title: '{name}', description: '', tags: [], visibility: 'PRIVATE' };
  const file = (settings: Record<string, unknown>) => {
    const r = parseBackup(JSON.stringify({ app: 'yt-upload-presets', format: 1, presets: [preset], activeId: 'mine', settings }));
    if (!r.ok) throw new Error('fixture');
    return r;
  };
  const cur = () => ({ settings: { ...defaultSettings(), lang: 'en' as const }, cfg: {} });

  it('a backup carries them out and back in', () => {
    const templates = [{ id: 'x', label: 'Mine', description: '{name} — {year}' }];
    const mine = { ...defaultSettings(), singleMaxMin: 8, singleTags: ['lofi'], singleVisibility: 'PUBLIC' as const, singleTemplates: templates, singleTemplateId: 'x' };
    const out = buildBackup({ presets: [preset], activeId: 'mine', counters: {}, settings: mine, cfg: {} }, '5.0.0');
    const { data, presets } = file(out.settings as Record<string, unknown>);
    expect(applyBackup(data, presets, true, cur()).settings).toMatchObject({
      singleMaxMin: 8, singleTags: ['lofi'], singleVisibility: 'PUBLIC', singleTemplates: templates, singleTemplateId: 'x',
    });
  });

  it('a file with malformed values is cleaned on the way in', () => {
    const wild = file({ singleMaxMin: 0, singleTemplates: [{ id: 3 }], singleTags: 'not a list' });
    const s = applyBackup(wild.data, wild.presets, true, cur()).settings!;
    expect(s.singleMaxMin).toBe(SINGLE_MAX_MIN_DEFAULT);
    expect(s.singleTemplates).toEqual(defaultSettings().singleTemplates);
    expect(s.singleTags).toEqual([]);
  });
});
