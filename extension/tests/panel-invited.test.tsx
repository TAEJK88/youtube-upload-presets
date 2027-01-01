// @vitest-environment happy-dom
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { CopyrightTab } from '../entrypoints/sidepanel/tabs/CopyrightTab';
import { InvitedHere } from '../entrypoints/sidepanel/tabs/copyright/InvitedHere';
import { setLang } from '../lib/i18n';
import { toPanelData } from '../lib/panel/data';
import { claimsStateWith, fakeClaims, fakeLive, fakePanel, renderPanel } from './panel-fake';

beforeEach(() => fakeBrowser.reset());
afterEach(() => { cleanup(); setLang('en'); });

const SWITCH = 'Auto-accept waiting collab invites';
const invited = [{ inviter: 'UCx', name: '@mix', videos: 3 }];
const withSettings = (s: Record<string, unknown>) => fakePanel({ data: toPanelData({ settings: s }) });

describe('the invited channel in the Collab tool', () => {
  it('is there before any video list is read', async () => {
    renderPanel(<CopyrightTab />, fakePanel(), fakeLive(), fakeClaims({ state: claimsStateWith({ invited }) }));
    const tab = screen.getByRole('tab', { name: /Collab/ });
    await expect.poll(() => (tab as HTMLButtonElement).disabled).toBe(false);
    fireEvent.mouseDown(tab, { button: 0 });
    expect(await screen.findByRole('switch', { name: SWITCH })).toBeTruthy();
    expect(screen.getByText('Read video list')).toBeTruthy();
    expect(screen.getByText('⏳ 3 video(s) waiting from @mix')).toBeTruthy();
  });
  it('the switch is off at first and writes the setting', () => {
    const api = fakePanel();
    renderPanel(<InvitedHere state={claimsStateWith()} busy={false} />, api);
    const sw = screen.getByRole('switch', { name: SWITCH });
    expect(sw.getAttribute('aria-checked')).toBe('false');
    expect(screen.queryByText('Accept now')).toBeNull();
    fireEvent.click(sw);
    expect(api.write.settings).toHaveBeenCalledWith({ collabAutoAccept: true });
  });
  it('"Accept now" asks the tab; not while a job runs', () => {
    const api = fakePanel();
    renderPanel(<InvitedHere state={claimsStateWith({ invited })} busy={false} />, api);
    fireEvent.click(screen.getByText('Accept now'));
    expect(api.send).toHaveBeenCalledWith('claims:acceptWaiting', undefined);
    cleanup();
    renderPanel(<InvitedHere state={claimsStateWith({ invited })} busy />);
    expect((screen.getByText('Accept now') as HTMLButtonElement).disabled).toBe(true);
  });
  it('with auto-accept off in Settings it is off and says what to turn on', () => {
    renderPanel(<InvitedHere state={claimsStateWith({ invited })} busy={false} />, withSettings({ autoAcceptInvite: false, collabAutoAccept: true }));
    const sw = screen.getByRole('switch', { name: SWITCH }) as HTMLButtonElement;
    expect([sw.disabled, sw.getAttribute('aria-checked')]).toEqual([true, 'false']);
    expect(screen.getByText('Turn on "Auto-accept channel permission invites" in Settings first')).toBeTruthy();
  });
});
