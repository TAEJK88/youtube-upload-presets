// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { noteUploads, pageNow, pageQuiet } from '../lib/studio/page-quiet';

const CH = '/channel/UCaaaaaaaaaaaaaaaaaaaaaa';
const at = (path: string) => (window as unknown as { happyDOM: { setURL(u: string): void } }).happyDOM.setURL(`https://studio.youtube.com${path}`);
// happy-dom lays nothing out: an element counts as shown unless it is hidden
const rects = Element.prototype.getClientRects;
beforeEach(() => {
  Element.prototype.getClientRects = function (this: Element) { return (this.closest('[hidden]') ? [] : [{}]) as unknown as DOMRectList; };
});
afterEach(() => { Element.prototype.getClientRects = rects; document.body.innerHTML = ''; });

describe('pageQuiet', () => {
  it.each(['/', CH, `${CH}/`, `${CH}/videos`, `${CH}/videos/upload?filter=%5B%5D`, `${CH}/analytics/tab-overview/period-default`])('may leave %s', (p) => {
    at(p);
    expect(pageQuiet()).toBe(true);
  });
  it.each(['/video/abc/edit', `${CH}/editing/profile`, `${CH}/comments/inbox`, '/playlist/PL1/edit', `${CH}/collaboration/UCb`, `${CH}/videos/upload?d=acd&v=1&inviterChannelId=UCb`, `${CH}/videos/upload?d=ud&udvid=1`, `${CH}?sttick=1`])('stays on %s', (p) => {
    at(p);
    expect(pageQuiet()).toBe(false);
  });
  it('stays while a dialog shows, something is typed, or videos are ticked', () => {
    at(CH);
    document.body.innerHTML = '<ytcp-dialog></ytcp-dialog>';
    expect(pageQuiet()).toBe(false);
    document.body.innerHTML = '<ytcp-dialog hidden></ytcp-dialog><ytcp-bulk-actions hidden></ytcp-bulk-actions><input>';
    expect(pageQuiet()).toBe(true);
    document.querySelector('input')!.focus();
    expect(pageQuiet()).toBe(false);
    document.body.innerHTML = '<ytcp-bulk-actions></ytcp-bulk-actions>';
    expect(pageQuiet()).toBe(false);
  });
});

describe('pageNow: where a round under way finds the page', () => {
  it('its own invite pages and lists are free, a page to work on is not', () => {
    document.body.innerHTML = '<ytcp-dialog></ytcp-dialog><input>';
    for (const p of [CH, `${CH}/collaboration/UCb`, `${CH}/videos/upload?d=acd&v=1&inviterChannelId=UCb`]) { at(p); expect(pageNow()).toBe('free'); }
    document.querySelector('input')!.focus();
    expect(pageNow()).toBe('typing');
    at('/video/abc/edit');
    expect(pageNow()).toBe('left');
  });
});

// Last: what it notes holds until the page loads again.
it('a page where an upload dialog was open is not left by itself, also after it closed', () => {
  at(CH);
  document.body.innerHTML = '<ytcp-uploads-dialog><tp-yt-paper-dialog></tp-yt-paper-dialog></ytcp-uploads-dialog>';
  const d = document.querySelector('tp-yt-paper-dialog') as HTMLElement;
  Object.defineProperty(d, 'offsetParent', { value: document.body });
  noteUploads();
  document.body.innerHTML = '';
  expect(pageQuiet()).toBe(false);
});
