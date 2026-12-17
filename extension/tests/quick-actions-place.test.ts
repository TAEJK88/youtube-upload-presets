// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installQuickActions } from '../lib/studio/quick-actions';

// Where the bar under Studio's title goes. Studio's "Titles and thumbnails" box (Dec 2026)
// sets the thumbnail and the title side by side in a flex row; a bar placed in that row
// took the title's width and left it a few pixels wide, one letter per line.
let host: HTMLElement;
vi.mock('../lib/studio/automation', async (orig) => ({
  ...(await orig<typeof import('../lib/studio/automation')>()),
  getDetailsHost: () => host,
  isVisible: () => true,
  getTitleBox: (h: Element | null) => h?.querySelector('ytcp-video-title') ?? null,
}));

const div = (style: string, ...kids: Element[]) => {
  const d = document.createElement('div');
  d.setAttribute('style', style);
  d.append(...kids);
  return d;
};

let dispose: () => void;
beforeEach(() => {
  vi.useFakeTimers();
  document.body.replaceChildren();
});
afterEach(() => {
  dispose?.();
  vi.useRealTimers();
});

describe('title quick-action bar', () => {
  it('goes under the thumbnail and title row, not into it', () => {
    const title = document.createElement('ytcp-video-title');
    const row = div('display:flex', document.createElement('ytcp-video-thumbnail-editor'), title);
    const content = div('display:flex', row);
    host = div('display:flex;flex-direction:column', div('display:block', content));
    document.body.append(host);

    dispose = installQuickActions();
    vi.advanceTimersByTime(1000);

    expect(row.children).toHaveLength(2);
    expect(content.nextElementSibling?.classList.contains('ytp-qa')).toBe(true);
  });

  it('still sits right after the title when the title has its own line', () => {
    const title = document.createElement('ytcp-video-title');
    host = div('display:flex;flex-direction:column', div('display:block', title));
    document.body.append(host);

    dispose = installQuickActions();
    vi.advanceTimersByTime(1000);

    expect(title.nextElementSibling?.classList.contains('ytp-qa')).toBe(true);
  });

  it('is placed once, not again on every check', () => {
    const title = document.createElement('ytcp-video-title');
    const row = div('display:flex', document.createElement('ytcp-video-thumbnail-editor'), title);
    host = div('display:flex;flex-direction:column', div('display:block', div('display:flex', row)));
    document.body.append(host);

    dispose = installQuickActions();
    vi.advanceTimersByTime(5000);

    expect(document.querySelectorAll('.ytp-qa')).toHaveLength(1);
  });
});
