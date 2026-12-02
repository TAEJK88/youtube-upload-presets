// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueueCard } from '../entrypoints/sidepanel/tabs/QueueCard';
import { SettingsTab } from '../entrypoints/sidepanel/tabs/SettingsTab';
import { setLang } from '../lib/i18n';
import { toPanelData } from '../lib/panel/data';
import type { ViewItem } from '../lib/studio/queue-view';
import { fakePanel, pickOption, renderPanel, viewWith } from './panel-fake';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const templates = [{ id: 'a', label: 'Basic', description: '{name}' }, { id: 'b', label: 'Long', description: '{name}\n\nmore' }];
const data = (extra: Record<string, unknown> = {}) => {
  setLang('en');
  return toPanelData({ settings: { singleTemplates: templates, singleTemplateId: 'a', ...extra } });
};
const card = (it: Partial<ViewItem>, open = true) => {
  const view = viewWith([it]);
  const api = fakePanel({ view, data: data() });
  renderPanel(<QueueCard it={view.items[0]!} open={open} onOpen={() => {}} />, api);
  return api;
};

describe('single track on a queue card', () => {
  it('the closed card says the video is a single track', () => {
    card({ single: true, singleAuto: true, duration: 180 }, false);
    expect(screen.getByText('Single track')).toBeTruthy();
  });

  it('a single track picks a description template instead of a preset, and has no Artists field', () => {
    const api = card({ single: true, singleAuto: true, duration: 180 });
    expect(screen.queryByLabelText('Preset')).toBe(null);
    expect(screen.queryByLabelText('Artists')).toBe(null);
    pickOption(screen.getByLabelText('Description template'), /Long/);
    expect(api.send).toHaveBeenCalledWith('queue:edit', { op: 'template', id: 'i0', templateId: 'b' });
  });

  it('the switch sets the card by hand; a card set by hand can go back to the length deciding', () => {
    const api = card({ single: false, singleAuto: true, duration: 3600 });
    expect(screen.getByText('Auto · videos under 20 min')).toBeTruthy();
    fireEvent.click(screen.getByRole('switch', { name: 'Single track' }));
    expect(api.send).toHaveBeenCalledWith('queue:edit', { op: 'single', id: 'i0', single: true });
    expect(screen.queryByRole('button', { name: 'Decide by video length again' })).toBe(null);
    cleanup();
    const byHand = card({ single: true, singleAuto: false, duration: 3600 });
    fireEvent.click(screen.getByRole('button', { name: 'Decide by video length again' }));
    expect(byHand.send).toHaveBeenCalledWith('queue:edit', { op: 'single', id: 'i0', single: null });
  });

  it('the title can be regenerated from the file name', () => {
    card({ single: true, singleAuto: true, duration: 180, titleEdited: true });
    expect(screen.getByRole('button', { name: 'Regenerate title from file name' })).toBeTruthy();
  });
});

describe('Settings → Single track', () => {
  it('the switch, the minutes, the visibility and the tags write their settings', () => {
    const api = fakePanel({ data: data() });
    renderPanel(<SettingsTab />, api);
    fireEvent.click(screen.getByRole('switch', { name: 'Short videos are single tracks' }));
    expect(api.write.settings).toHaveBeenCalledWith({ singleAuto: false });
    const min = screen.getByRole('spinbutton', { name: /Shorter than/ });
    fireEvent.focus(min);
    fireEvent.change(min, { target: { value: '15' } });
    fireEvent.blur(min);
    expect(api.write.settings).toHaveBeenCalledWith({ singleMaxMin: 15 });
    pickOption(screen.getByRole('combobox', { name: 'Single track visibility' }), /Public/);
    expect(api.write.settings).toHaveBeenCalledWith({ singleVisibility: 'PUBLIC' });
    fireEvent.change(screen.getByLabelText('Single track tags'), { target: { value: 'beat, lofi' } });
    expect(api.write.settings).toHaveBeenCalledWith({ singleTags: ['beat', 'lofi'] });
  });

  it('the title ending shows (Official Music) by default and writes what is typed', () => {
    const api = fakePanel({ data: data() });
    renderPanel(<SettingsTab />, api);
    const end = screen.getByLabelText('Title ending') as HTMLInputElement;
    expect(end.value).toBe('(Official Music)');
    fireEvent.change(end, { target: { value: '(Official Audio)' } });
    expect(api.write.settings).toHaveBeenCalledWith({ singleTitleEnd: '(Official Audio)' });
  });

  it('templates: pick the default, edit its name and text, add one', () => {
    const api = fakePanel({ data: data() });
    renderPanel(<SettingsTab />, api);
    pickOption(screen.getByRole('combobox', { name: 'Default template' }), /Long/);
    expect(api.write.settings).toHaveBeenCalledWith({ singleTemplateId: 'b' });
    fireEvent.change(screen.getByLabelText('Template name'), { target: { value: 'Basic 2' } });
    expect(api.write.settings).toHaveBeenCalledWith({ singleTemplates: [{ ...templates[0], label: 'Basic 2' }, templates[1]] });
    fireEvent.change(screen.getByLabelText('Template text'), { target: { value: '{name} ♪' } });
    expect(api.write.settings).toHaveBeenCalledWith({ singleTemplates: [{ ...templates[0], description: '{name} ♪' }, templates[1]] });
    fireEvent.click(screen.getByRole('button', { name: 'New template' }));
    const added = vi.mocked(api.write.settings).mock.calls.at(-1)![0];
    expect(added.singleTemplates).toHaveLength(3);
    expect(added.singleTemplateId).toBe(added.singleTemplates![2]!.id);
  });

  it('deleting a template asks first; the last one cannot be deleted', async () => {
    const api = fakePanel({ data: data() });
    renderPanel(<SettingsTab />, api);
    fireEvent.click(screen.getByRole('button', { name: 'Delete template' }));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Delete' })));
    expect(api.write.settings).toHaveBeenCalledWith({ singleTemplates: [templates[1]], singleTemplateId: 'b' });
    cleanup();
    renderPanel(<SettingsTab />, fakePanel({ data: data({ singleTemplates: [templates[0]] }) }));
    expect((screen.getByRole('button', { name: 'Delete template' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
