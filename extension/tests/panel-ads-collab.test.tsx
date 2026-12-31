// @vitest-environment happy-dom
import { cleanup, fireEvent, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { AskProvider } from '../entrypoints/sidepanel/ask';
import { ClaimsContext, LiveContext, PanelContext } from '../entrypoints/sidepanel/panel';
import { AdsView } from '../entrypoints/sidepanel/tabs/copyright/AdsView';
import { CollabView } from '../entrypoints/sidepanel/tabs/copyright/CollabView';
import { COMPACT_FROM } from '../entrypoints/sidepanel/tabs/copyright/video-picks';
import { setLang } from '../lib/i18n';
import { claimsWrite, toClaimsData, type ClaimsData } from '../lib/panel/claims-data';
import { adsInitial, adsWhere, collabWhere } from '../lib/panel/claims-runs';
import { claimsStateWith, fakeClaims, fakeLive, fakePanel, renderPanel } from './panel-fake';

vi.mock('sonner', async (orig) => ({ ...(await orig<typeof import('sonner')>()), toast: vi.fn() }));
// The open channel's own @handle is looked up on youtube.com: never from a test.
vi.mock('../lib/panel/channels', async (orig) => ({ ...(await orig<typeof import('../lib/panel/channels')>()), lookupHandle: vi.fn(async () => '@looked') }));
// The handles are written through the background (claims:op); here the write is watched.
vi.mock('../lib/panel/claims-data', async (orig) => ({ ...(await orig<typeof import('../lib/panel/claims-data')>()), claimsWrite: vi.fn(async () => undefined) }));

beforeEach(() => {
  fakeBrowser.reset();
  vi.mocked(toast).mockClear();
  vi.mocked(claimsWrite).mockReset().mockResolvedValue(undefined as never);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  setLang('en');
});

const RELOAD = 'This tab is not connected to the extension yet — reload this tab';
const ads = [
  { videoId: 'a', video: 'A', privacy: 'public', length: 1, ineligible: false, status: '' },
  { videoId: 'b', video: 'B', privacy: 'private', length: 1, ineligible: false, status: '' },
  { videoId: 'c', video: 'C', privacy: 'public', length: 1, ineligible: true, status: '' },
];
const vids = [{ videoId: 'x', video: 'Lofi Mix', privacy: 'public', length: 1 }, { videoId: 'y', video: 'Jazz', privacy: 'private', length: 1 }];

describe('ads and Collab picks', () => {
  it('starts with the eligible ones not turned on yet (5293)', () => {
    expect(adsInitial({ date: '', total: 3, rows: ads }, { b: { state: 'on', msg: '', date: '' } })).toEqual(['a']);
    // one that failed is tried again
    expect(adsInitial({ date: '', total: 3, rows: ads }, { a: { state: 'failed', msg: 'x', date: '' } })).toEqual(['a', 'b']);
  });
  it('the chips (5323–5326)', () => {
    expect(adsWhere('settings', ads)).toEqual(['a', 'b']);
    expect(adsWhere('public', ads)).toEqual(['a']);
    expect(adsWhere('all', ads)).toEqual(['a', 'b', 'c']);
    expect(adsWhere('none', ads)).toEqual([]);
  });
  it('Collab chips act on the rows the search shows (5517–5538)', () => {
    const res = { y: { state: 'failed', msg: '', date: '' } };
    expect(collabWhere('shown', vids, res, 'lofi')).toEqual({ add: ['x'], del: [] });
    expect(collabWhere('public', vids, res, '')).toEqual({ add: ['x'], del: ['y'] });
    expect(collabWhere('never', vids, res, '')).toEqual({ add: ['x'], del: ['y'] });
    expect(collabWhere('failed', vids, res, '')).toEqual({ add: ['y'], del: ['x'] });
    expect(collabWhere('none', vids, res, ' JAZZ ')).toEqual({ add: [], del: ['y'] });
  });
});

const state = claimsStateWith();
const adsData = (over: Record<string, unknown> = {}) =>
  toClaimsData('UC1', { 'adsScan:UC1': { date: '2026-01-01T00:00:00.000Z', total: 9, rows: ads }, ...over });
const collabData = (over: Record<string, unknown> = {}) =>
  toClaimsData('UC1', { 'collabScan:UC1': { date: '2026-01-01T00:00:00.000Z', total: 2, rows: vids }, ...over });
// renderPanel's tree, for a rerender with new data (another tree would remount the view).
function mount(ui: (d: ClaimsData) => ReactElement, data: ClaimsData, api = fakePanel()) {
  const live = fakeLive();
  const claims = fakeClaims();
  const wrap = (d: ClaimsData) => (
    <PanelContext.Provider value={api}>
      <LiveContext.Provider value={live}>
        <ClaimsContext.Provider value={claims}>
          <AskProvider>{ui(d)}</AskProvider>
        </ClaimsContext.Provider>
      </LiveContext.Provider>
    </PanelContext.Provider>
  );
  const r = renderPanel(ui(data), api, live, claims);
  return { ...r, api, to: (d: ClaimsData) => r.rerender(wrap(d)) };
}
const box = (name: string | RegExp) => screen.getByRole('checkbox', { name }) as HTMLInputElement;
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;

describe('Ads view', () => {
  it('lists the videos with ads off, the eligible ones ticked, and says what was turned on or failed', () => {
    renderPanel(<AdsView data={adsData({ 'adsResults:UC1': { b: { state: 'on', msg: '', date: '' }, c: { state: 'failed', msg: 'No switch', date: '' } } })} state={state} busy={false} idle />);
    expect(screen.getByRole('heading', { name: 'Videos with ads off — Mine' })).toBeTruthy();
    expect(screen.getByText(/^Finds videos with ads off and turns them on · 3 of 9 videos · checked /)).toBeTruthy();
    // The scan in three numbers: off, only off in settings, ineligible.
    for (const [n, label] of [['3', 'Off'], ['2', 'Only off in settings'], ['1', 'YouTube says ineligible']] as const) {
      expect(screen.getByText(label, { selector: 'span' }).previousElementSibling!.textContent).toBe(n);
    }
    expect(screen.getByText('Auto-pilot also turns on ads: off')).toBeTruthy();
    expect([box('A').checked, box('B').checked, box('C').checked]).toEqual([true, false, false]);
    expect(screen.getByText('⚠ YouTube says ineligible')).toBeTruthy();
    expect(screen.getAllByText('Ads off (setting)').length).toBe(2);
    expect(screen.getByText('✅ Turned on')).toBeTruthy();
    expect(screen.getByText('❌ No switch')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Close' })).toBe(null); // a sub-tab: nothing to close
  });

  it('Turn on ads (N) sends the ticked ids in the list\'s order', () => {
    const api = fakePanel();
    renderPanel(<AdsView data={adsData()} state={state} busy={false} idle />, api);
    expect(button('💰 Turn on ads (2)')).toBeTruthy();
    fireEvent.click(box('C'));
    fireEvent.click(box('A'));
    expect(button('💰 Turn on ads (2)')).toBeTruthy();
    fireEvent.click(box('A')); // ticked last, first in the list
    fireEvent.click(button('💰 Turn on ads (3)'));
    expect(api.send).toHaveBeenCalledWith('claims:ads', ['a', 'b', 'c']);
  });

  it('a newer scan under the open view (Recheck) starts the ticks again from its own rows', () => {
    const next = [{ videoId: 'n1', video: 'New 1', privacy: 'public', length: 1, ineligible: false, status: '' }, { videoId: 'n2', video: 'New 2', privacy: 'public', length: 1, ineligible: true, status: '' }];
    const v = mount((d) => <AdsView data={d} state={state} busy={false} idle />, adsData());
    fireEvent.click(box('C'));
    v.to(adsData()); // the same scan again (another key changed): the ticks stay
    expect(button('💰 Turn on ads (3)')).toBeTruthy();
    v.to(adsData({ 'adsScan:UC1': { date: '2026-02-02T00:00:00.000Z', total: 9, rows: next } }));
    expect([box('New 1').checked, box('New 2').checked]).toEqual([true, false]);
    fireEvent.click(button('💰 Turn on ads (1)'));
    expect(v.api.send).toHaveBeenCalledWith('claims:ads', ['n1']);
  });

  it('the chips tick exactly their rows; with nothing ticked the button is off', () => {
    const api = fakePanel();
    renderPanel(<AdsView data={adsData()} state={state} busy={false} idle />, api);
    fireEvent.click(button('Public only'));
    expect([box('A').checked, box('B').checked, box('C').checked]).toEqual([true, false, false]);
    fireEvent.click(button('All'));
    expect(button('💰 Turn on ads (3)')).toBeTruthy();
    fireEvent.click(button('Only off in settings'));
    expect([box('A').checked, box('B').checked, box('C').checked]).toEqual([true, true, false]);
    fireEvent.click(button('None'));
    expect(button('💰 Turn on ads (0)').disabled).toBe(true);
    expect(api.send).not.toHaveBeenCalled();
  });

  it('Recheck asks the tab for a new ads scan', () => {
    const api = fakePanel();
    renderPanel(<AdsView data={adsData()} state={state} busy={false} idle />, api);
    fireEvent.click(button('↻ Recheck'));
    expect(api.send).toHaveBeenCalledWith('claims:scan', 'ads');
  });

  it('a tab that does not take the message is said once', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const api = fakePanel({ send: vi.fn(async () => { throw new Error('No response'); }) as never });
    renderPanel(<AdsView data={adsData()} state={state} busy={false} idle />, api);
    fireEvent.click(button('💰 Turn on ads (2)'));
    await vi.waitFor(() => expect(toast).toHaveBeenCalledWith(RELOAD, { id: 'not-connected' }));
  });

  it('an empty list says every video has ads on', () => {
    renderPanel(<AdsView data={adsData({ 'adsScan:UC1': { date: '2026-01-01', total: 0, rows: [] } })} state={state} busy={false} idle />);
    expect(screen.getByText('🎉 All videos have ads on')).toBeTruthy();
    expect(button('💰 Turn on ads (0)').disabled).toBe(true);
  });

  it('in Thai', () => {
    setLang('th');
    renderPanel(<AdsView data={adsData()} state={state} busy={false} idle />);
    expect(screen.getByRole('heading', { name: 'คลิปที่ปิดโฆษณาอยู่ — Mine' })).toBeTruthy();
    expect(button('💰 เปิดโฆษณา (2)')).toBeTruthy();
    expect(button('↻ เช็กใหม่')).toBeTruthy();
  });
  // THAIB-1 review: the list stays open while its run goes on; nothing new starts from it meanwhile.
  it('while the tab is busy, Turn on ads and Recheck are off and send nothing', () => {
    const api = fakePanel();
    renderPanel(<AdsView data={adsData()} state={state} busy idle={false} />, api);
    expect(button('💰 Turn on ads (2)').disabled).toBe(true);
    expect(button('↻ Recheck').disabled).toBe(true);
    fireEvent.click(button('💰 Turn on ads (2)'));
    expect(api.send).not.toHaveBeenCalled();
  });
  // THAIB-1 review 2: the list stays mounted after its run; a second press must not redo the batch.
  it('a video the run turned on leaves the picks; a failed one stays, and a tick by hand still holds', () => {
    const v = mount((d) => <AdsView data={d} state={state} busy={false} idle />, adsData());
    expect(button('💰 Turn on ads (2)')).toBeTruthy(); // A and B: eligible, not on
    const results = { 'adsResults:UC1': { a: { state: 'on', msg: '', date: '' }, b: { state: 'failed', msg: 'No switch', date: '' } } };
    v.to(adsData(results));
    expect([box('A').checked, box('B').checked]).toEqual([false, true]);
    expect(button('💰 Turn on ads (1)')).toBeTruthy();
    fireEvent.click(box('A')); // ticked again on purpose
    v.to(adsData(results)); // the same results read again
    expect(box('A').checked).toBe(true);
  });
});

describe('Collab view', () => {
  const handles = () => screen.getByRole('textbox', { name: 'Channels to invite' }) as HTMLInputElement;
  // the saved channels, and which are picked
  const chips = () => Object.fromEntries([...document.querySelectorAll('[aria-label="Saved channels"] button[aria-pressed]')].map((b) => [b.textContent!.replace('✓', ''), b.getAttribute('aria-pressed') === 'true']));
  const chipOf = (h: string) => screen.getByRole('button', { name: new RegExp(`^(✓ ?)?${h}$`) });
  const enter = (text: string) => { fireEvent.change(handles(), { target: { value: text } }); fireEvent.keyDown(handles(), { key: 'Enter' }); };

  it('lists the videos unticked, with the stored handles, the invite links and past results', () => {
    renderPanel(<CollabView data={collabData({
      collabHandles: '@a, @b', 'collabLinks:UC1': { '@a': 'https://studio.youtube.com/invite/1' },
      'collabResults:UC1': { x: { state: 'done', msg: 'Invited @a', date: '' }, y: { state: 'failed', msg: 'No dialog', date: '' } },
    })} state={state} busy={false} idle />);
    expect(screen.getByRole('heading', { name: 'Collab — Mine' })).toBeTruthy();
    expect(screen.getByText(/^Invite other channels as collaborators · 2 videos · read /)).toBeTruthy();
    // Three steps in the order the work is done; the invite link's explanation sits with step 3.
    expect(screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual(['1Channels to invite', '2Pick videos (0)', '3Send the invite link']);
    expect(screen.getByText(/^YouTube doesn't send the invite itself: .* covers every video\)$/)).toBeTruthy();
    expect(chips()).toEqual({ '@a': true, '@b': true });
    expect([box('Lofi Mix').checked, box('Jazz').checked]).toEqual([false, false]);
    expect(screen.getByText('@a: https://studio.youtube.com/invite/1')).toBeTruthy();
    expect(screen.getByText('✅ Invited @a')).toBeTruthy();
    expect(screen.getByText('❌ No dialog')).toBeTruthy();
    expect(button('🤝 Invite (0 videos)').disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Close' })).toBe(null); // a sub-tab: nothing to close
  });

  it('Invite without a handle says so and stays; with one it sends the ticked ids and the handles', () => {
    const api = fakePanel();
    renderPanel(<CollabView data={collabData()} state={state} busy={false} idle />, api);
    fireEvent.click(box('Jazz'));
    fireEvent.click(button('🤝 Invite (1 videos)'));
    expect(toast).toHaveBeenCalledWith('Enter the @handle of the channel to invite first');
    expect(api.send).not.toHaveBeenCalled();
    fireEvent.change(handles(), { target: { value: 'a, @b' } });
    fireEvent.click(box('Lofi Mix'));
    fireEvent.click(button('🤝 Invite (2 videos)'));
    expect(api.send).toHaveBeenCalledWith('claims:collab', { videoIds: ['x', 'y'], handles: ['@a', '@b'] });
  });

  it('Enter saves a channel as a chip and picks it; a tap skips it; × forgets it', () => {
    renderPanel(<CollabView data={collabData({ collabChannels: ['@Old'] })} state={state} busy={false} idle />);
    expect(chips()).toEqual({ '@Old': false });
    enter('new');
    expect(chips()).toEqual({ '@Old': false, '@new': true });
    expect(handles().value).toBe('');
    expect(vi.mocked(claimsWrite).mock.calls).toEqual([[{ op: 'list', key: 'collabChannels', add: ['@new'] }], [{ op: 'set', key: 'collabHandles', value: '@new' }]]);
    fireEvent.click(chipOf('@Old'));
    expect(claimsWrite).toHaveBeenLastCalledWith({ op: 'set', key: 'collabHandles', value: '@new, @Old' });
    fireEvent.click(chipOf('@new'));
    expect(chips()).toEqual({ '@Old': true, '@new': false });
    vi.mocked(claimsWrite).mockClear();
    fireEvent.click(button('Forget @Old'));
    expect(chips()).toEqual({ '@new': false });
    expect(vi.mocked(claimsWrite).mock.calls.map(([op]) => op)).toEqual([expect.objectContaining({ op: 'list', key: 'collabChannels', del: expect.arrayContaining(['@Old']) }), { op: 'set', key: 'collabHandles', value: '' }]);
    enter('@old'); // forgotten, then wanted again
    expect(chips()).toMatchObject({ '@Old': true });
    expect(claimsWrite).toHaveBeenCalledWith({ op: 'list', key: 'collabChannels', add: ['@old'] });
  });

  it('only the picked chips are invited, and a handle typed without Enter counts', () => {
    const api = fakePanel();
    renderPanel(<CollabView data={collabData({ collabChannels: ['@a', '@b', '@c'], collabHandles: '@c' })} state={state} busy={false} idle />, api);
    fireEvent.click(box('Jazz'));
    fireEvent.click(chipOf('@a'));
    fireEvent.change(handles(), { target: { value: 'late' } });
    fireEvent.click(button('🤝 Invite (1 videos)'));
    expect(api.send).toHaveBeenCalledWith('claims:collab', { videoIds: ['y'], handles: ['@a', '@c', '@late'] });
  });

  it('a link typed instead of a handle is said, stays in the box and starts nothing', () => {
    const api = fakePanel();
    renderPanel(<CollabView data={collabData({ collabHandles: '@a' })} state={state} busy={false} idle />, api);
    fireEvent.click(box('Jazz'));
    fireEvent.change(handles(), { target: { value: 'https://youtube.com/@x' } });
    fireEvent.click(button('🤝 Invite (1 videos)'));
    expect(toast).toHaveBeenCalledWith('Not an @handle: https://youtube.com/@x');
    expect(handles().value).toBe('https://youtube.com/@x');
    expect(api.send).not.toHaveBeenCalled();
  });

  it('the open channel is never offered or invited, though the chips are shared', () => {
    const api = fakePanel();
    api.data!.channels = [{ id: 'UC1', name: 'Mine', avatar: '', handle: '@Mine' }] as never;
    renderPanel(<CollabView data={collabData({ collabChannels: ['@mine', '@b'], collabHandles: '@mine, @b' })} state={state} busy={false} idle />, api);
    expect(chips()).toEqual({ '@b': true });
    enter('@mine');
    expect(toast).toHaveBeenCalledWith('@Mine is this channel');
    fireEvent.click(box('Jazz'));
    fireEvent.click(button('🤝 Invite (1 videos)'));
    expect(api.send).toHaveBeenCalledWith('claims:collab', { videoIds: ['y'], handles: ['@b'] });
  });

  it('an unknown @handle of the open channel is looked up on Invite, for the way back', async () => {
    const api = fakePanel();
    renderPanel(<CollabView data={collabData({ collabHandles: '@b' })} state={state} busy={false} idle />, api);
    fireEvent.click(box('Jazz'));
    fireEvent.click(button('🤝 Invite (1 videos)'));
    await vi.waitFor(() => expect(api.write.channels).toHaveBeenCalledTimes(1));
    const change = vi.mocked(api.write.channels).mock.calls[0]![0] as (l: unknown[]) => unknown[];
    expect(change([{ id: 'UC1', name: 'Mine', avatar: '', handle: '' }, { id: 'UC2', name: 'B', avatar: '', handle: '@b' }]))
      .toEqual([{ id: 'UC1', name: 'Mine', avatar: '', handle: '@looked' }, { id: 'UC2', name: 'B', avatar: '', handle: '@b' }]);
  });

  it('at most 10 are picked; one more is saved, not picked', () => {
    const ten = Array.from({ length: 10 }, (_, i) => `@c${i}`);
    renderPanel(<CollabView data={collabData({ collabChannels: ten, collabHandles: ten.join(', ') })} state={state} busy={false} idle />);
    enter('@more');
    expect(chips()).toMatchObject({ '@c0': true, '@c9': true, '@more': false });
    expect(toast).toHaveBeenCalledWith('At most 10 channels per run');
    fireEvent.click(chipOf('@more'));
    expect(chips()['@more']).toBe(false);
  });

  it('a newer scan under the open view (Reload list) starts with nothing ticked', () => {
    const v = mount((d) => <CollabView data={d} state={state} busy={false} idle />, collabData());
    fireEvent.click(box('Jazz'));
    v.to(collabData({ collabHandles: '@a' })); // the same scan again: the tick stays
    expect(button('🤝 Invite (1 videos)')).toBeTruthy();
    v.to(collabData({ 'collabScan:UC1': { date: '2026-02-02T00:00:00.000Z', total: 1, rows: [{ videoId: 'n1', video: 'New 1', privacy: 'public', length: 1 }] } }));
    expect(box('New 1').checked).toBe(false);
    expect(button('🤝 Invite (0 videos)').disabled).toBe(true);
  });

  it('a handles write that fails is a failed save, not a tab that is not connected', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(claimsWrite).mockRejectedValue(new Error('boom'));
    renderPanel(<CollabView data={collabData()} state={state} busy={false} idle />);
    enter('@a');
    await vi.waitFor(() => expect(toast).toHaveBeenCalledWith("Couldn't save (boom)", { id: 'save-failed' }));
    expect(toast).not.toHaveBeenCalledWith(RELOAD, expect.anything());
  });

  it('the search hides rows, and the chips act on the rows shown only', () => {
    renderPanel(<CollabView data={collabData({ 'collabResults:UC1': { y: { state: 'failed', msg: 'No dialog', date: '' } } })} state={state} busy={false} idle />);
    fireEvent.click(button('Failed only'));
    expect([box('Lofi Mix').checked, box('Jazz').checked]).toEqual([false, true]);
    fireEvent.change(screen.getByRole('textbox', { name: 'Search video titles…' }), { target: { value: 'lofi' } });
    expect(screen.queryByRole('checkbox', { name: 'Jazz' })).toBe(null);
    fireEvent.click(button('All shown'));
    expect(button('🤝 Invite (2 videos)')).toBeTruthy(); // Jazz is hidden and stays ticked
    fireEvent.click(button('None'));
    expect(button('🤝 Invite (1 videos)')).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: 'Search video titles…' }), { target: { value: '' } });
    fireEvent.click(button('Not invited yet'));
    expect([box('Lofi Mix').checked, box('Jazz').checked]).toEqual([true, false]);
    fireEvent.click(button('Public only'));
    expect([box('Lofi Mix').checked, box('Jazz').checked]).toEqual([true, false]);
  });

  it('Copy puts the invite link on the clipboard and says whose it is', async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    renderPanel(<CollabView data={collabData({ 'collabLinks:UC1': { '@a': 'https://l/1' } })} state={state} busy={false} idle />);
    fireEvent.click(button('Copy'));
    expect(writeText).toHaveBeenCalledWith('https://l/1');
    await vi.waitFor(() => expect(toast).toHaveBeenCalledWith("Copied @a's link"));
    vi.unstubAllGlobals();
  });

  it('a clipboard that refuses is said as a failed copy', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: vi.fn(async () => { throw new Error('denied'); }) } });
    renderPanel(<CollabView data={collabData({ 'collabLinks:UC1': { '@a': 'https://l/1' } })} state={state} busy={false} idle />);
    fireEvent.click(button('Copy'));
    await vi.waitFor(() => expect(toast).toHaveBeenCalledWith("Couldn't copy"));
    vi.unstubAllGlobals();
  });

  it('Reload list asks the tab for a new Collab scan; a tab that does not answer is said', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const api = fakePanel({ send: vi.fn(async () => { throw new Error('No response'); }) as never });
    renderPanel(<CollabView data={collabData()} state={state} busy={false} idle />, api);
    fireEvent.click(button('↻ Reload list'));
    expect(api.send).toHaveBeenCalledWith('claims:scan', 'collab');
    await vi.waitFor(() => expect(toast).toHaveBeenCalledWith(RELOAD, { id: 'not-connected' }));
  });

  it('a channel with no videos says so', () => {
    renderPanel(<CollabView data={collabData({ 'collabScan:UC1': { date: '2026-01-01', total: 0, rows: [] } })} state={state} busy={false} idle />);
    expect(screen.getByText('This channel has no videos yet')).toBeTruthy();
  });

  it('in Thai', () => {
    setLang('th');
    renderPanel(<CollabView data={collabData()} state={state} busy={false} idle />);
    expect(screen.getByRole('textbox', { name: 'ช่องที่จะเชิญ' })).toBeTruthy();
    expect(button('🤝 เชิญ (0 คลิป)')).toBeTruthy();
    expect(button('↻ อ่านรายการใหม่')).toBeTruthy();
  });

  it('while the tab is busy, Invite and Reload list are off and send nothing', () => {
    const api = fakePanel();
    renderPanel(<CollabView data={collabData()} state={state} busy idle={false} />, api);
    fireEvent.change(handles(), { target: { value: '@a' } });
    fireEvent.click(box('Jazz'));
    expect(button('🤝 Invite (1 videos)').disabled).toBe(true);
    expect(button('↻ Reload list').disabled).toBe(true);
    fireEvent.click(button('🤝 Invite (1 videos)'));
    expect(api.send).not.toHaveBeenCalled();
  });

  it('a video the run invited leaves the picks; a failed one stays ticked to retry', () => {
    const v = mount((d) => <CollabView data={d} state={state} busy={false} idle />, collabData());
    fireEvent.click(box('Lofi Mix'));
    fireEvent.click(box('Jazz'));
    expect(button('🤝 Invite (2 videos)')).toBeTruthy();
    v.to(collabData({ 'collabResults:UC1': { x: { state: 'done', msg: '', date: '' }, y: { state: 'failed', msg: 'No dialog', date: '' } } }));
    expect([box('Lofi Mix').checked, box('Jazz').checked]).toEqual([false, true]);
    expect(button('🤝 Invite (1 videos)')).toBeTruthy();
  });

  it('shows waiting/accepted per video and Accept now per invite link', () => {
    const api = fakePanel();
    const inviter = 'UCinviter00000000000000';
    const invitee = 'UCinvitee00000000000000';
    const d = toClaimsData(inviter, {
      [`collabScan:${inviter}`]: { date: '2026-01-01T00:00:00.000Z', total: 2, rows: vids },
      [`collabLinks:${inviter}`]: { '@friend': `https://studio.youtube.com/channel/${invitee}/collaboration/${inviter}` },
      [`collabResults:${inviter}`]: {
        x: { state: 'done', msg: 'Invited @friend', date: '2026-10-15T10:00:00.000Z' },
        y: { state: 'done', msg: 'Invited @friend', date: '2026-10-15T10:00:00.000Z' },
      },
      inviteAccepted: { [invitee]: { [inviter]: { videos: { x: Date.now() } } } },
    });
    renderPanel(<CollabView data={d} state={state} busy={false} idle />, api);
    expect(screen.getByText('🤝 @friend accepted')).toBeTruthy();
    expect(screen.getByText('⏳ Waiting for @friend to accept')).toBeTruthy();
    expect(screen.getByText('⏳ 1 video(s) waiting for @friend to accept')).toBeTruthy();
    fireEvent.click(button('Accept now'));
    expect(api.send).toHaveBeenCalledWith('claims:acceptInvites', '@friend');
  });

  it('starts pre-ticked when scan.picked is set from Studio\'s selection bar, skipping videos already finished since', () => {
    const v = mount((d) => <CollabView data={d} state={state} busy={false} idle />, collabData({
      'collabScan:UC1': { date: '2026-12-31T02:00:00.000Z', total: 2, rows: vids, picked: ['x', 'y'] },
      'collabResults:UC1': {
        x: { state: 'done', msg: 'Invited @a', date: '2026-12-30T00:00:00.000Z' }, // older than scan: still ticked
        y: { state: 'done', msg: 'Invited @a', date: '2026-12-31T02:05:00.000Z' }, // finished after scan: skipped
      },
    }));
    expect([box('Lofi Mix').checked, box('Jazz').checked]).toEqual([true, false]);
    expect(button('🤝 Invite (1 videos)')).toBeTruthy();
    // A fresh selection updates the ticks
    v.to(collabData({
      'collabScan:UC1': { date: '2026-12-31T03:00:00.000Z', total: 2, rows: vids, picked: ['y'] },
    }));
    expect([box('Lofi Mix').checked, box('Jazz').checked]).toEqual([false, true]);
  });
});

describe('the video lists fold and go compact', () => {
  const many = Array.from({ length: COMPACT_FROM }, (_, i) => ({ videoId: `v${i}`, video: i ? `Mix ${i}` : 'Lofi Mix', privacy: 'private', length: 1 }));
  const long = (over: Record<string, unknown> = {}) => collabData({ 'collabScan:UC1': { date: '2026-01-01', total: many.length, rows: many }, ...over });
  const fold = (name: RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
  const search = (v: string) => fireEvent.change(screen.getByRole('textbox', { name: 'Search video titles…' }), { target: { value: v } });

  it('folds the whole list away and back; the ticks hold and the bar still counts them', () => {
    renderPanel(<CollabView data={collabData()} state={state} busy={false} idle />);
    fireEvent.click(box('Jazz'));
    const head = fold(/^Video list \(2\) · 1 picked$/);
    expect(head.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(head);
    expect(head.getAttribute('aria-expanded')).toBe('false');
    const panel = document.getElementById(head.getAttribute('aria-controls')!)!;
    expect(panel.hasAttribute('inert')).toBe(true); // folded rows are out of the tab order
    expect(panel.getAttribute('data-open')).toBe('false');
    fireEvent.click(head);
    expect(panel.hasAttribute('inert')).toBe(false);
    expect(box('Jazz').checked).toBe(true);
    expect(button('🤝 Invite (1 videos)')).toBeTruthy();
  });

  it('a short list starts with full cards; Compact rows puts each on one line, a success as an icon', () => {
    renderPanel(<CollabView data={collabData({ 'collabResults:UC1': { x: { state: 'done', msg: 'Invited @a', date: '' } } })} state={state} busy={false} idle />);
    expect(screen.getByText('✅ Invited @a')).toBeTruthy();
    fireEvent.click(button('☰ Compact rows'));
    expect(screen.queryByText('✅ Invited @a')).toBe(null);
    expect(screen.getByRole('img', { name: '✅ Invited @a' }).textContent).toBe('✅');
    expect(screen.getByRole('link', { name: 'Lofi Mix' }).getAttribute('title')).toBe('Lofi Mix'); // the full title on hover
    fireEvent.click(box('Lofi Mix'));
    expect(box('Lofi Mix').checked).toBe(true);
    fireEvent.click(button('▤ Full rows'));
    expect(screen.getByText('✅ Invited @a')).toBeTruthy();
  });

  it('a failure keeps its reason in words on a compact row (no hover on touch)', () => {
    renderPanel(<AdsView data={adsData({ 'adsResults:UC1': { c: { state: 'failed', msg: 'No switch', date: '' } } })} state={state} busy={false} idle />);
    fireEvent.click(button('☰ Compact rows'));
    expect(screen.getByText('❌ No switch')).toBeTruthy();
    expect(screen.queryByRole('img', { name: '❌ No switch' })).toBe(null);
    expect(screen.getByRole('img', { name: '⚠ YouTube says ineligible' })).toBeTruthy();
  });

  it(`a scan of ${COMPACT_FROM} or more starts compact each time the view opens, and the search does not switch it`, () => {
    renderPanel(<CollabView data={long()} state={state} busy={false} idle />);
    expect(button('▤ Full rows')).toBeTruthy();
    search('lofi');
    expect(fold(/^Showing 1 of 16 videos · 0 picked$/)).toBeTruthy();
    expect(button('▤ Full rows')).toBeTruthy();
    fireEvent.click(button('▤ Full rows'));
    cleanup();
    renderPanel(<CollabView data={long()} state={state} busy={false} idle />); // a switch lasts while the view is open
    expect(button('▤ Full rows')).toBeTruthy();
  });

  it('with a search on, the bar says shown of all, and the ticks of every row', () => {
    renderPanel(<CollabView data={collabData()} state={state} busy={false} idle />);
    fireEvent.click(box('Jazz'));
    search('lofi');
    expect(fold(/^Showing 1 of 2 videos · 1 picked$/)).toBeTruthy();
    search('');
    expect(fold(/^Video list \(2\) · 1 picked$/)).toBeTruthy();
  });

  it('a newer scan under the open view starts the fold and the row mode again from its own size', () => {
    const v = mount((d) => <CollabView data={d} state={state} busy={false} idle />, collabData());
    fireEvent.click(fold(/^Video list \(2\) · 0 picked$/));
    expect(fold(/^Video list/).getAttribute('aria-expanded')).toBe('false');
    v.to(long()); // Reload list: the stored scan, read after the view opened
    expect(fold(/^Video list \(16\)/).getAttribute('aria-expanded')).toBe('true');
    expect(button('▤ Full rows')).toBeTruthy();
  });

  it('a search typed with the list folded unfolds it, so the rows it finds are in sight; clearing it does not', () => {
    renderPanel(<CollabView data={collabData()} state={state} busy={false} idle />);
    fireEvent.click(fold(/^Video list \(2\)/));
    search('lofi');
    expect(fold(/^Showing 1 of 2 videos/).getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(fold(/^Showing 1 of 2 videos/)); // folded by hand to reach step 3
    fireEvent.click(button('All shown')); // a chip, above the fold, still works on the rows found
    expect(fold(/^Showing 1 of 2 videos · 1 picked$/).getAttribute('aria-expanded')).toBe('false');
    search(''); // clearing finds nothing new: the list stays folded
    expect(fold(/^Video list \(2\) · 1 picked$/).getAttribute('aria-expanded')).toBe('false');
  });

  it('a search that finds nothing says so', () => {
    renderPanel(<CollabView data={collabData()} state={state} busy={false} idle />);
    search('zzz');
    expect(fold(/^Showing 0 of 2 videos · 0 picked$/)).toBeTruthy();
    expect(screen.getByText('No videos match the search')).toBeTruthy();
  });

  it('a video title opens its Studio page; a tab the browser refuses is logged, not thrown', async () => {
    const create = vi.spyOn(fakeBrowser.tabs, 'create').mockRejectedValue(new Error('No window'));
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    renderPanel(<CollabView data={collabData()} state={state} busy={false} idle />);
    fireEvent.click(screen.getByRole('link', { name: 'Jazz' }));
    expect(create).toHaveBeenCalledWith({ url: 'https://studio.youtube.com/video/y/edit' });
    await vi.waitFor(() => expect(err).toHaveBeenCalledWith('[ytup] open tab failed', 'https://studio.youtube.com/video/y/edit', expect.any(Error)));
  });

  it('in Thai', () => {
    setLang('th');
    renderPanel(<CollabView data={collabData()} state={state} busy={false} idle />);
    expect(fold(/^รายการคลิป \(2\) · เลือกแล้ว 0$/)).toBeTruthy();
    expect(button('☰ แถวย่อ')).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: 'ค้นหาชื่อคลิป…' }), { target: { value: 'jazz' } });
    expect(fold(/^แสดง 1 จาก 2 คลิป · เลือกแล้ว 0$/)).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: 'ค้นหาชื่อคลิป…' }), { target: { value: 'zzz' } });
    expect(screen.getByText('ไม่พบคลิปที่ตรงกับคำค้น')).toBeTruthy();
  });
});
