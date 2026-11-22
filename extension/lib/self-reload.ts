import { browser } from 'wxt/browser';
import { runnerHeld } from './runner-lock';

// Local auto-update (scripts/auto-update.sh pulls and rebuilds the unpacked folder): every build
// writes build-id.txt last (wxt.config.ts). The background remembers the id it was loaded with
// (storage.session: kept across service-worker restarts, cleared by a reload) and reloads the
// extension once the folder holds another build, but never while an upload or copyright /
// Reschedule run holds the runner lock: a reload would cut it off mid-page.
export const BUILD_FILE = 'build-id.txt';
export const BUILD_KEY = 'loadedBuild';
export const REBUILD_ALARM = 'rebuild-check';

interface Deps { fetch: typeof fetch; held: () => Promise<boolean>; reload: () => void }
const live: Deps = { fetch: (...a) => fetch(...a), held: runnerHeld, reload: () => browser.runtime.reload() };

// '' while a build is under way (wxt empties the folder first) or for a build without the file.
const onDisk = (f: typeof fetch) =>
  // getURL is typed to wxt's entrypoints; the stamp is written outside them (wxt.config.ts).
  f((browser.runtime.getURL as (p: string) => string)(`/${BUILD_FILE}`), { cache: 'no-store' })
    .then((r) => (r.ok ? r.text() : ''))
    .then((t) => t.trim(), () => '');

export async function reloadIfRebuilt(d: Deps = live): Promise<boolean> {
  const now = await onDisk(d.fetch);
  if (!now) return false;
  const loaded = (await browser.storage.session.get(BUILD_KEY))[BUILD_KEY];
  if (typeof loaded !== 'string') {
    await browser.storage.session.set({ [BUILD_KEY]: now });
    return false;
  }
  if (loaded === now || (await d.held())) return false;
  d.reload();
  return true;
}

// Called once from the background, at its top level (MV3 listeners).
export function registerSelfReload(): void {
  browser.alarms.onAlarm.addListener((a) => {
    if (a.name === REBUILD_ALARM) void reloadIfRebuilt().catch((e) => console.warn('[ytup] rebuild check', e));
  });
  void browser.alarms.get(REBUILD_ALARM)
    .then((cur) => (cur ? undefined : browser.alarms.create(REBUILD_ALARM, { periodInMinutes: 1 })))
    .catch((e) => console.warn('[ytup] rebuild alarm', e));
  // The first check records the build this load came from.
  void reloadIfRebuilt().catch((e) => console.warn('[ytup] rebuild check', e));
}
