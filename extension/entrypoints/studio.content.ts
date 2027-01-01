import '@/lib/debug-capture/studio'; // FIRST: the debug page shows what goes wrong below
import { stopOnInvalidated } from '@/lib/content-lifecycle';
import { createAcceptRun } from '@/lib/accept-run';
import { createChannelSwitch } from '@/lib/channel-switch';
import {
  acceptDeps, acceptInvitesFromPanel, acceptWaitingFromPanel, adsFromPanel, autopilotDue, claimsState, collabFromPanel, initClaimsLock, installBackGuard, installConfirmWatch, setCfgRefresh, setAcceptRun, setChannelSwitcher, setClaimsLock,
  setClaimsUi, stopAll, trimFromPanel,
} from '@/lib/claims/claims';
import { createClaimsPage } from '@/lib/claims/page';
import { disposeClaimsStore, flushClaims } from '@/lib/claims/store';
import { loadClaimsData, wireClaims } from '@/lib/claims/wiring';
import { createFileBridge } from '@/lib/file-bridge-client';
import { initI18n, L } from '@/lib/i18n';
import { browserEnv, createInviteWatcher, INVITE_KEYS } from '@/lib/invite';
import { MAIN_CH, type MainOps } from '@/lib/main-ops';
import { onMessage, sendMessage } from '@/lib/messages';
import { rpcClient, windowEndpoint } from '@/lib/rpc';
import { createSyncStore } from '@/lib/sync-store';
import { getChannel, refreshCfg } from '@/lib/studio/channel';
import { rememberChannel, switchChannel } from '@/lib/studio/channels';
import { createContentUi, resumeFromPause, startFromPanel, storeWriteFailed } from '@/lib/studio/content-ui';
import { activityTab, fabModel, mountFab } from '@/lib/studio/fab';
import { applyToOpenDialog, installManualFill } from '@/lib/studio/manual-fill';
import { installTitleMark, setTitleMark } from '@/lib/studio/page-notify';
import { setPageUi } from '@/lib/studio/page-ui';
import { installQuickActions } from '@/lib/studio/quick-actions';
import { installCollabSelect, installDraftApply } from '@/lib/studio/draft-select';
import { renameApply, renameList } from '@/lib/studio/rename';
import { rescheduleApply, rescheduleList } from '@/lib/studio/reschedule';
import { getQueueFile, setBridge } from '@/lib/studio/queue-files';
import { uploadDialogOpen, waitFor } from '@/lib/studio/automation';
import { createBgWatch } from '@/lib/studio/bg-uploads';
import { installShortcuts } from '@/lib/studio/shortcuts';
import { followStoredChanges, handleQueueAdd, handleQueueEdit, handleQueueRelink } from '@/lib/studio/queue-edit';
import { clearAll, removeItem, resumeDrafts, retryItem, stopQueue } from '@/lib/studio/queue-ops';
import { createPauseWatch } from '@/lib/studio/queue-pause';
import {
  abortedRun, abortRun, Claims, currentItemId, installIntercept, isStartBinding, otherTabRunning, queue, requestStop, running, setCfgReader, setOtherTabRuns,
  sentFiles, setRunnerLock, startSummary, tornDown, uploadOf,
} from '@/lib/studio/queue-runner';
import { flushQueue, installUnloadGuard, queueChannel } from '@/lib/studio/queue-store';
import { adoptQueueChannel, createLockFollower, elsewhere, mayEdit, resumeQueue, watchLockLifecycle, watchRunLifecycle } from '@/lib/studio/queue-sync';
import { queueView } from '@/lib/studio/queue-view';
import { showIfOrphaned } from '@/lib/studio/reload-banner';
import { disposeState, initState, setPatchFailed } from '@/lib/studio/state';
import { diagnoseUploadDialog } from '@/lib/studio/upload-dialog';
import { heldAcquire, sayOnce, USERSCRIPT_HERE, userscriptHere, userscriptWatch } from '@/lib/studio/userscript-here';

export default defineContentScript({
  matches: ['https://studio.youtube.com/*'],
  async main(ctx) {
    await initI18n();
    // Everything below that outlives a reload of the extension is stopped through `stop`.
    const stop = stopOnInvalidated(ctx);
    // Orphaned by an extension update / reload: tell the user to reload the tab. Added first,
    // so it runs last (teardowns run in reverse), after the FAB is gone.
    stop.add(() => showIfOrphaned(browser.runtime));
    stop.add(disposeState);
    if (ctx.isInvalid) return;

    // The same watchers as on www.youtube.com: invite links can land on Studio, and the
    // post-switch "Oops" recovery runs here.
    const store = await createSyncStore(INVITE_KEYS);
    stop.add(() => store.dispose());
    if (ctx.isInvalid) return;
    const env = browserEnv(store, {
      setInterval: (fn, ms) => ctx.setInterval(fn, ms),
      clearInterval: (id) => clearInterval(id),
      setTimeout: (fn, ms) => ctx.setTimeout(fn, ms),
    }, flushClaims);
    // its polls keep pace in a hidden tab too: a round goes on there
    const sw = createChannelSwitch({ ...env, setInterval: env.steadyInterval! });
    sw.watchChannelSwitcher();
    sw.recoverAfterSwitch();
    let visitEnded = false;
    const invite = createInviteWatcher({ ...env, onVisitEnd: () => { visitEnded = true; } });
    invite.watchInvite();
    invite.armSpaPoll();
    invite.openAfterSwitch();

    const main = rpcClient<MainOps>(windowEndpoint(window, window.location.origin), MAIN_CH);
    stop.add(() => main.dispose('extension reloaded'));
    const readCfg = (keys: string[]) => main('getCfg', keys);

    if (ctx.isInvalid) return;
    try {
      await initState();
    } catch (e) {
      console.error('[ytup] page automation is off:', e);
      return;
    }
    if (ctx.isInvalid) return;
    // The copyright data (per channel; one writer, the background) and Studio's own API.
    stop.add(disposeClaimsStore); // first: a teardown while it loads drops what it loaded
    await loadClaimsData();
    if (ctx.isInvalid) return;
    // Studio's API for the copyright module (its own client: 30 s, the userscript's fetch had no
    // timeout; getCfg keeps 10 s, D22), and the queue's schedule avoids the channel's scheduled
    // videos (refreshChanSched, user.js 1899).
    const yt = rpcClient<MainOps>(windowEndpoint(window, window.location.origin), MAIN_CH, 30_000);
    stop.add(() => yt.dispose('extension reloaded'));
    stop.add(wireClaims((path, body) => yt('youtubei', path, body)));
    await refreshCfg(readCfg);
    // The preflight and the start read ytcfg again themselves (startSummary / startQueue).
    setCfgReader(readCfg);
    stop.add(() => setCfgReader(null));

    const files = createFileBridge(document);
    setBridge(files);
    stop.add(() => {
      setBridge(null);
      files.dispose();
    });
    const ui = createContentUi();
    setPageUi(ui);
    stop.add(() => ui.dispose());
    // The copyright module's pane is the side panel's Copyright tab now (D24): this tab sends it
    // the status card, the log lines and the lists to open, and runs the scans it asks for.
    const claims = createClaimsPage({ toast: (m) => ui.toast(m), refreshCfg: () => refreshCfg(readCfg) });
    setClaimsUi(claims.ui);
    stop.add(() => {
      claims.dispose();
      setClaimsUi(null);
    });
    onMessage('claims:view', () => claimsState());
    // A scan takes minutes: answer now, report through claims:state / claims:log / claims:show.
    onMessage('claims:scan', ({ data }) => void claims.scan(data));
    // The channel's worker lease and the automation lock for copyright jobs (D26), asked before
    // the first tick; then what the panel and the Auto-pilot alarm ask this tab to do (D25, D27).
    // While the Tampermonkey userscript is in the page (call 7) the lock is not asked for, and a
    // tab that held it lets it go: a step that changes pages waits, as it waits for another tab.
    const releaseClaims = () => void sendMessage('runner:release', 'claims').catch(() => {});
    const holdsClaims = () => sendMessage('runner:holds', 'claims');
    const sayUserscript = sayOnce((m) => ui.toast(m)); // one page toast per load, for the lock and the queue
    setClaimsLock({
      worker: (ch, force) => sendMessage('runner:worker', { ch, force }),
      acquire: heldAcquire(() => sendMessage('runner:acquire', 'claims'), userscriptHere, sayUserscript, releaseClaims, holdsClaims),
      release: releaseClaims,
      holds: holdsClaims,
    });
    await initClaimsLock();
    if (ctx.isInvalid) return;
    stop.add(installBackGuard());
    setCfgRefresh(() => refreshCfg(readCfg));
    stop.add(() => setCfgRefresh(async () => {}));
    // An invite link as the destination: the channel's page first, then the link (P5-invite-two-step).
    setChannelSwitcher((t, next) => invite.switchThenOpen(sw, t, next));
    // Accepting on every invited channel in turn (lib/accept-run.ts); its poll keeps pace in a hidden tab.
    const accept = createAcceptRun(env, { ...acceptDeps, visitEnded: () => visitEnded, halt: () => invite.halt() });
    setAcceptRun(accept);
    stop.add(() => setAcceptRun(null));
    env.steadyInterval!(() => void accept.tick().catch((e) => console.error('[ytup] accept round', e)), 1000);
    stop.add(installConfirmWatch());
    // A run asked from the panel is refused with the reason while the userscript is there.
    const unlessUserscript = <T,>(run: () => T) => (userscriptHere() ? void ui.toast(USERSCRIPT_HERE()) : run());
    onMessage('claims:trim', ({ data }) => unlessUserscript(() => trimFromPanel(data)));
    onMessage('claims:ads', ({ data }) => unlessUserscript(() => adsFromPanel(data)));
    onMessage('claims:collab', ({ data }) => unlessUserscript(() => collabFromPanel(data)));
    onMessage('claims:acceptInvites', ({ data }) => unlessUserscript(() => acceptInvitesFromPanel(data)));
    onMessage('claims:acceptWaiting', () => unlessUserscript(() => acceptWaitingFromPanel()));
    // Reschedule (Tools tab): this tab reads the channel afresh and starts the run; not while the
    // userscript is in the page, like the other runs (its answer says so to the panel too).
    onMessage('reschedule:list', () => rescheduleList());
    onMessage('reschedule:apply', ({ data }) => unlessUserscript(() => rescheduleApply(data)) ?? { error: USERSCRIPT_HERE() });
    // Rename (Tools tab): the same, for titles.
    onMessage('rename:list', () => renameList());
    onMessage('rename:apply', ({ data }) => unlessUserscript(() => renameApply(data)) ?? { error: USERSCRIPT_HERE() });
    onMessage('claims:stop', () => stopAll());
    onMessage('claims:autopilot', ({ data }) => void autopilotDue(data).catch((e) => console.error('[ytup] autopilot nudge', e)));
    // The userscript's FAB: opens the side panel (needs the click's user gesture — see README), on
    // the running task's tab; while nothing runs, on the tab it shows (3294–3295).
    const fab = mountFab(() => ui.openDrawer(activityTab()));
    stop.add(() => fab.remove());
    // Filled now, not at the first tick: the first clamp to the window needs its real width.
    fab.update(fabModel());
    setPatchFailed(storeWriteFailed);
    stop.add(() => setPatchFailed(null));
    const releaseLock = () => void sendMessage('runner:release', 'queue').catch(() => {});
    // The lock is ours: whatever the cached flag says, no other tab runs. It is asked with this tab's
    // channel, so tabs on other channels keep saving (runner-lock CHANNEL_KEY). askLock rejects when
    // the message fails (watchLockLifecycle tells that from a refusal); acquireLock says no.
    // Not while an accept round is moving through the channels: the switch would cut the upload off.
    const askLock = async () => {
      if (accept.away()) return false;
      const ok = await sendMessage('runner:acquire', { job: 'queue', channel: queueChannel() });
      if (ok && accept.away()) { // it left meanwhile
        releaseLock();
        return false;
      }
      if (ok) setOtherTabRuns(false);
      return ok;
    };
    const acquireLock = () => askLock().catch((e) => (console.error('[ytup] runner lock', e), false));
    setRunnerLock({
      acquire: acquireLock,
      // The run's last statuses are saved before the lock goes: a mirror tab that sees it
      // free cuts what it still has as uploading (followOtherTab).
      release: () => {
        flushQueue();
        releaseLock();
      },
    });
    // Leaving Studio (or the extension going away) frees the lock at once. Best effort: the
    // background also frees it when this tab closes or leaves Studio. Back from the
    // back/forward cache mid-run, the page takes it again, or aborts the run when another
    // tab took it meanwhile (queue-sync watchLockLifecycle).
    const offLock = watchLockLifecycle(window, {
      release: releaseLock,
      acquire: askLock,
      running: () => running,
      abort: () => abortRun(new Error(L('มีแท็บ Studio อื่นกำลังอัปโหลดคิวหรือทำงานด้านลิขสิทธิ์อยู่', 'Another Studio tab is already running the queue or copyright work'))),
      stop: requestStop,
      toast: (m) => ui.toast(m),
    });
    const offRunLife = watchRunLifecycle(document, window, () => running, () => queue.find((i) => i.id === currentItemId())?.file.name ?? '');
    stop.add(() => {
      offLock();
      offRunLife();
      requestStop();
      void sendMessage('runner:release', 'all').catch(() => {});
    });
    stop.add(() => setOtherTabRuns(false));
    // The lock is asked about when the background says it changed, on coming back to the tab,
    // and every 30 s from the tick (queue-sync createLockFollower).
    const lockFollower = createLockFollower({ ask: elsewhere });
    onMessage('runner:changed', () => lockFollower.now());
    const refresh = () => { if (document.visibilityState === 'visible') lockFollower.now(); };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    stop.add(() => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    });
    await resumeQueue(getChannel().id);

    onMessage('queue:add', ({ data: ids }) => handleQueueAdd(ids, mayEdit));
    // Not while the userscript is there: an error answer, so the panel shows no summary first.
    onMessage('queue:preflight', () => (userscriptHere() ? { error: USERSCRIPT_HERE() } : startSummary()));
    onMessage('queue:start', ({ data: seen }) => {
      if (userscriptHere()) return void ui.toast(USERSCRIPT_HERE());
      if (!isStartBinding(seen)) return;
      // A run can take hours: answer now, report through queue:state.
      void startFromPanel(ui, seen)
        .catch((e) => console.error('[ytup] run', e))
        .finally(elsewhere);
    });
    onMessage('queue:stop', () => {
      stopQueue();
      void elsewhere();
    });
    onMessage('queue:retry', async ({ data: id }) => {
      if (typeof id === 'string' && await mayEdit()) retryItem(id);
    });
    onMessage('queue:resume', async ({ data: id }) => {
      if (typeof id === 'string' && await mayEdit()) retryItem(id, true);
    });
    // Followed by a Start from the panel: held like one while the userscript is in the page.
    onMessage('queue:resumeAll', async () => {
      if (userscriptHere()) return ui.toast(USERSCRIPT_HERE()), 0;
      return await mayEdit() ? resumeDrafts() : 0;
    });
    onMessage('queue:remove', async ({ data: id }) => {
      if (typeof id === 'string' && await mayEdit()) removeItem(id);
    });
    onMessage('queue:clearAll', async () => {
      if (await mayEdit()) clearAll();
    });
    onMessage('queue:view', () => queueView(ui.state()));
    onMessage('queue:edit', ({ data }) => handleQueueEdit(data, mayEdit));
    onMessage('queue:relink', ({ data }) => handleQueueRelink(data, mayEdit));
    onMessage('channel:switch', ({ data }) => switchChannel(sw, data));
    stop.add(installShortcuts());
    stop.add(followStoredChanges());
    onMessage('fill:apply', () => applyToOpenDialog());
    onMessage('diag:dialogInfo', () => diagnoseUploadDialog());

    stop.add(installIntercept());
    stop.add(installManualFill());
    stop.add(installQuickActions());
    stop.add(installDraftApply());
    stop.add(installCollabSelect());
    installTitleMark();
    stop.add(() => setTitleMark(''));
    stop.add(installUnloadGuard());
    // The userscript appends its root after this script may have answered a first queue:view,
    // or taken a Start: the panel is told at once (its banner, QueueView.userscript), and a
    // queue found running with it there stops after its current video (userscript-here userscriptWatch).
    const watchUserscript = userscriptWatch({ running: () => running, stop: requestStop, said: sayUserscript, changed: () => ui.schedule() });
    // A queue paused at YouTube's daily limit goes on from here when its 24 hours are over
    // (queue-pause.ts); not while the userscript is in the page, as no run starts then.
    const pauseWatch = createPauseWatch({
      channelId: () => getChannel().id,
      pending: () => queue.filter((i) => i.status === 'pending').length,
      running: () => running || userscriptHere(),
      resume: () => resumeFromPause(ui).finally(elsewhere),
      toast: (m) => ui.toast(m),
    });
    // Saved videos whose files Studio is still receiving: their cards follow the upload, and one cut
    // off (a reload, 2026-12-10) is resumed from the Content list with its kept file (bg-uploads.ts).
    // Not in a tab that mirrors another's run, nor beside a run, an open dialog or the userscript;
    // a file is handed only from the tab in view (two tabs on Content would both see the row).
    const bgWatch = createBgWatch({
      doc: document,
      items: () => queue,
      canWrite: () => !otherTabRunning() && !tornDown() && !abortedRun(),
      canResume: () => !running && !accept.away() && !uploadDialogOpen() && !userscriptHere() && document.visibilityState === 'visible',
      changed: (it) => ui.item(it),
      getFile: (it) => getQueueFile(it.id, it.src),
      path: () => location.pathname,
      back: () => history.back(),
      titleOf: (it) => (it.videoId && uploadOf(it.videoId)?.title) || '',
      sentHere: (id) => sentFiles.has(id),
      markSent: (id) => void sentFiles.add(id),
      videoStates: (ids) => Claims?.videoStates?.(ids) ?? Promise.resolve(null),
      toast: (m) => ui.toast(m),
      waitFor: (fn, ms) => waitFor(fn, ms),
    });
    ctx.setInterval(() => {
      lockFollower.tick();
      watchUserscript();
      // Its own try: a failure here must not stop the progress bar.
      try {
        rememberChannel(getChannel());
        void adoptQueueChannel(getChannel().id).catch((e) => console.error('[ytup] queue channel', e));
      } catch (e) {
        console.error('[ytup] channel memory', e);
      }
      try {
        ui.tick();
      } catch (e) {
        console.error('[ytup] progress', e);
      }
      try {
        claims.tick();
      } catch (e) {
        console.error('[ytup] copyright tick', e);
      }
      try {
        pauseWatch.tick();
      } catch (e) {
        console.error('[ytup] pause watch', e);
      }
      void bgWatch.tick().catch((e) => console.error('[ytup] bg uploads', e)); // async: it catches its own
      // Its own try too: a failing tick must not freeze the FAB, nor the FAB the tick. Said on
      // the page with the progress half, once for both (renderActivity() was in that half, 6375).
      try {
        fab.update(fabModel());
      } catch (e) {
        console.error('[ytup] fab', e);
        ui.progressFailed(e);
      }
    }, 800);
  },
});
