// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RenameView } from '../entrypoints/sidepanel/tabs/copyright/RenameView';
import type { PanelApi } from '../entrypoints/sidepanel/panel';
import { claimsWrite, toClaimsData } from '../lib/panel/claims-data';
import { fakePanel, renderPanel } from './panel-fake';

vi.mock('sonner', async (orig) => ({ ...(await orig<typeof import('sonner')>()), toast: vi.fn() }));
// The pattern set and the history are written through the background (claims:op); here the writes are watched.
vi.mock('../lib/panel/claims-data', async (orig) => ({ ...(await orig<typeof import('../lib/panel/claims-data')>()), claimsWrite: vi.fn(async () => undefined) }));

const row = (videoId: string, title: string, views = 0) => ({ videoId, title, views, at: Date.UTC(2026, 0, 1), artists: [], track1: '', trackcount: '' });
const rows = [row('aaaaaaaaaaa', 'Mix A', 10), row('bbbbbbbbbbb', 'Mix B', 2000), row('ccccccccccc', 'Mix C')];
const env = { year: '2026', producer: 'Me' };
function tab(answers: Record<string, (data?: unknown) => unknown>) {
  const send = vi.fn(async (type: string, data?: unknown) => answers[type]?.(data)) as unknown as PanelApi['send'];
  return { api: fakePanel({ send }), send: send as unknown as ReturnType<typeof vi.fn> };
}
const list = () => ({ 'rename:list': () => ({ rows, env }) });
const box = (name: string) => screen.getByRole('checkbox', { name }) as HTMLInputElement;
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
const stored = (o: Record<string, unknown> = {}) => toClaimsData('UC1', o);
const view = (o: { lines?: string[]; rev?: number; rolls?: Record<string, number>; run?: unknown; history?: unknown; busy?: boolean } = {}) => (
  <RenameView channelName="Mine" busy={!!o.busy} open data={stored({
    'renameSet:UC1': { lines: o.lines ?? ['{title} | New'], rev: o.rev ?? 1, rolls: o.rolls ?? {} },
    ...(o.run ? { 'renameRun:UC1': o.run } : {}),
    ...(o.history ? { 'renameHistory:UC1': o.history } : {}),
  })} />
);

beforeEach(() => { vi.mocked(toast).mockClear(); vi.mocked(claimsWrite).mockReset().mockResolvedValue(undefined as never); });
afterEach(() => cleanup());

describe('Rename (Tools tab)', () => {
  it("lists the channel's videos with their new titles, nothing ticked", async () => {
    const { api, send } = tab(list());
    renderPanel(view(), api);
    await screen.findByText('Mix A');
    expect(send).toHaveBeenCalledWith('rename:list', undefined);
    expect((screen.getByRole('textbox', { name: 'New title: Mix A' }) as HTMLInputElement).value).toBe('Mix A | New');
    expect(screen.getAllByRole('checkbox').every((b) => !(b as HTMLInputElement).checked)).toBe(true);
    expect(button('Rename 0 videos').disabled).toBe(true);
  });

  it('Select all ticks only videos whose title would change', async () => {
    renderPanel(view({ lines: ['{title}'] }), tab(list()).api);
    await screen.findByText('Mix A');
    fireEvent.click(button('Select all'));
    expect(box('Mix A').checked).toBe(false);
    expect(box('Mix A').disabled).toBe(true);
    expect(screen.getAllByText('Title stays the same').length).toBe(3);
  });

  it('a pattern with a typo says so, and its videos cannot be ticked', async () => {
    renderPanel(view({ lines: ['{a|b Mix'] }), tab(list()).api);
    await screen.findByText('Mix A');
    expect(screen.getByText('Line 1: a { or } has no partner')).toBeTruthy();
    fireEvent.click(button('Select all'));
    expect(box('Mix A').checked).toBe(false);
  });

  it('editing the patterns saves them once, as a new revision with no re-rolls', async () => {
    renderPanel(view({ rev: 4, rolls: { aaaaaaaaaaa: 2 } }), tab(list()).api);
    await screen.findByText('Mix A');
    const area = screen.getByRole('textbox', { name: 'Title patterns, one per line' });
    fireEvent.blur(area); // unchanged: nothing written
    expect(claimsWrite).not.toHaveBeenCalled();
    fireEvent.change(area, { target: { value: '{title} | New\n{Chill|Dark} {title}' } });
    fireEvent.blur(area);
    expect(claimsWrite).toHaveBeenCalledTimes(1);
    expect(claimsWrite).toHaveBeenCalledWith({ op: 'set', key: 'renameSet:UC1', value: { lines: ['{title} | New', '{Chill|Dark} {title}'], rev: 5, rolls: {} } });
  });

  it('Draw again saves one more re-roll for that video', async () => {
    renderPanel(view({ rev: 2, rolls: { aaaaaaaaaaa: 1 } }), tab(list()).api);
    await screen.findByText('Mix A');
    fireEvent.click(button('Draw again: Mix A'));
    expect(claimsWrite).toHaveBeenCalledWith({ op: 'set', key: 'renameSet:UC1', value: { lines: ['{title} | New'], rev: 2, rolls: { aaaaaaaaaaa: 2 } } });
  });

  it('Rename asks first, then sends exactly the ticked videos with titles typed by hand', async () => {
    const { api, send } = tab({ ...list(), 'rename:apply': () => ({ started: 2 }) });
    renderPanel(view(), api);
    await screen.findByText('Mix A');
    fireEvent.change(screen.getByRole('textbox', { name: 'New title: Mix B' }), { target: { value: 'Typed B' } });
    fireEvent.click(box('Mix A'));
    fireEvent.click(box('Mix B'));
    fireEvent.click(button('Rename 2 videos'));
    expect(await screen.findByText('Rename 2 videos?')).toBeTruthy();
    expect(send).not.toHaveBeenCalledWith('rename:apply', expect.anything());
    await act(async () => fireEvent.click(button('Rename now')));
    expect(send).toHaveBeenCalledWith('rename:apply', { items: [
      { videoId: 'aaaaaaaaaaa', from: 'Mix A', to: 'Mix A | New' },
      { videoId: 'bbbbbbbbbbb', from: 'Mix B', to: 'Typed B' },
    ] });
    await screen.findByText('Started: 2 videos');
  });

  it("the rows follow the run's states", async () => {
    const run = { active: true, started: 's', items: [
      { videoId: 'aaaaaaaaaaa', video: 'Mix A', state: 'renamed', msg: '', from: 'Mix A', to: 'Mix A | New' },
      { videoId: 'bbbbbbbbbbb', video: 'Mix B', state: 'skipped', msg: 'Changed in Studio', from: 'Mix B', to: 'Mix B | New' },
      { videoId: 'ccccccccccc', video: 'Mix C', state: 'failed', msg: 'Title field not found on the video page', from: 'Mix C', to: 'Mix C | New' },
    ] };
    renderPanel(view({ run }), tab(list()).api);
    await screen.findByText('Mix A');
    expect(screen.getByText('✅ Renamed')).toBeTruthy();
    expect(screen.getByText('⏭ Skipped: Changed in Studio')).toBeTruthy();
    expect(screen.getByText('❌ Title field not found on the video page')).toBeTruthy();
    expect(button('Rename 0 videos').disabled).toBe(true);
  });

  it('Restore sends back only the videos that still have the title we gave them', async () => {
    const history = { aaaaaaaaaaa: { from: 'Old A', to: 'Mix A', at: 'x' }, bbbbbbbbbbb: { from: 'Old B', to: 'Something else', at: 'x' } };
    const { api, send } = tab({ ...list(), 'rename:apply': () => ({ started: 1 }) });
    renderPanel(view({ history }), api);
    await screen.findByText('Mix A');
    expect(screen.getByText('2 renamed videos recorded')).toBeTruthy();
    fireEvent.click(button('Restore old titles'));
    await act(async () => fireEvent.click(await screen.findByRole('button', { name: 'Restore 1 videos' })));
    expect(send).toHaveBeenCalledWith('rename:apply', { items: [{ videoId: 'aaaaaaaaaaa', from: 'Mix A', to: 'Old A' }], restore: true });
  });

  it('a failed read shows the reason and Retry, never "no videos"', async () => {
    const answers = { 'rename:list': vi.fn(() => ({ error: "Couldn't read the channel's videos, try again" })) };
    renderPanel(view(), tab(answers).api);
    expect(await screen.findByText("Couldn't read the channel's videos, try again")).toBeTruthy();
    expect(screen.queryByText('No videos on this channel')).toBeNull();
    answers['rename:list'].mockReturnValue({ rows, env } as never);
    await act(async () => fireEvent.click(button('Retry')));
    await screen.findByText('Mix A');
  });
});
