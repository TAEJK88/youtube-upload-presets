import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renameOnEditPage } from '../lib/studio/rename-page';
// @ts-expect-error -- untyped test helper shared with the ported DOM tests
import { El, makeDocument } from './fake-dom.mjs';

// Typing is setEditable's (execCommand, which the fake document lacks): here it sets the text and
// marks the change the way Studio does, by turning the page's Save on.
let save: InstanceType<typeof El>;
vi.mock('../lib/studio/automation', async (orig) => ({
  ...(await orig<typeof import('../lib/studio/automation')>()),
  sleep: async () => {},
  waitFor: async (fn: () => unknown) => fn() || null,
  setEditable: vi.fn((box: { textContent: string }, text: string) => { box.textContent = text; save.removeAttribute('disabled'); }),
}));

const el = (tag: string, id = '') => { const e = new El(tag); if (id) e.id = id; return e; };
let clicks: string[];
let box: InstanceType<typeof El>;
// The edit page's details section: the title box (#title-textarea #textbox, as in the upload dialog)
// and the page's Save (ytcp-button#save), disabled until something changes.
function page(title: string | null) {
  const doc = makeDocument();
  const details = el('ytcp-video-details-section');
  if (title !== null) {
    const area = el('ytcp-social-suggestions-textbox', 'title-textarea');
    box = el('div', 'textbox');
    box.textContent = title;
    area.append(box);
    details.append(area);
  }
  save = el('ytcp-button', 'save');
  save.setAttribute('disabled', '');
  save.onclick = () => { clicks.push('save'); save.setAttribute('disabled', ''); };
  details.append(save);
  doc.body.append(details);
  vi.stubGlobal('document', doc);
}
const stage = vi.fn();
const on = () => true;
beforeEach(() => { clicks = []; });
afterEach(() => vi.unstubAllGlobals());

describe('renameOnEditPage', () => {
  it('puts the new title in and saves', async () => {
    page('Old');
    expect(await renameOnEditPage('Old', 'New', stage, on)).toEqual({ error: '', dirty: false });
    expect(box.textContent).toBe('New');
    expect(clicks).toEqual(['save']);
  });
  it('a video that already has the new title is done, nothing clicked', async () => {
    page('New');
    expect(await renameOnEditPage('Old', 'New', stage, on)).toEqual({ error: '', dirty: false, already: true });
    expect(clicks).toEqual([]);
  });
  it('a title changed in Studio since the list is skipped, untouched', async () => {
    page('Edited by hand');
    const r = await renameOnEditPage('Old', 'New', stage, on);
    expect(r).toMatchObject({ error: '', dirty: false, skipped: 'Changed in Studio' });
    expect(box.textContent).toBe('Edited by hand');
    expect(clicks).toEqual([]);
  });
  it('Stop after typing: no Save, and the change is left for the run to report', async () => {
    page('Old');
    let n = 0;
    const r = await renameOnEditPage('Old', 'New', stage, () => n++ < 1);
    expect(r).toEqual({ error: 'Stopped', dirty: true });
    expect(clicks).toEqual([]);
  });
  it('no title box: an error, nothing changed', async () => {
    page(null);
    expect(await renameOnEditPage('Old', 'New', stage, on)).toEqual({ error: 'Title field not found on the video page', dirty: false });
  });
});
