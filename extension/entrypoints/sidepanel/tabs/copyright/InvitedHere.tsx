import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import type { ClaimsState } from '@/lib/claims/types';
import { L } from '@/lib/i18n';
import { usePanel } from '../../panel';
import { notConnected, saveFailed } from '../../save-failed';

// The top of the Collab tool, there without a video list: on a channel that was invited, accept what
// waits by itself (one setting for every channel), or now. The tab works out what waits (ClaimsState).
export function InvitedHere({ state, busy }: { state: ClaimsState; busy: boolean }) {
  const { data, send, write } = usePanel();
  const clicks = data?.settings.autoAcceptInvite !== false; // Settings: nothing is accepted without it
  const title = L('กดยอมรับ Collab ที่รออยู่ให้อัตโนมัติ', 'Auto-accept waiting collab invites');
  return (
    <div className="flex flex-col gap-2 rounded-[12px] border border-tint/10 p-3">
      <label className="flex items-start gap-3">
        <Switch className="mt-0.5" aria-label={title} disabled={!data || !clicks} checked={clicks && !!data?.settings.collabAutoAccept}
          onCheckedChange={(on) => void write.settings({ collabAutoAccept: on }).catch(saveFailed)} />
        <span className="min-w-0">
          <b className="block text-[13px] font-medium">{title}</b>
          <small className="block text-xs text-fg3">{clicks
            ? L('เมื่อเปิดช่องที่คุณเชิญไว้ ระบบจะกดยอมรับให้ แล้วกลับมาหน้าเดิม', 'When you open a channel you invited, its invites are accepted, then you are back on the same page')
            : L('เปิด "กดยอมรับคำเชิญสิทธิ์ช่องให้อัตโนมัติ" ในแท็บตั้งค่าก่อน', 'Turn on "Auto-accept channel permission invites" in Settings first')}</small>
        </span>
      </label>
      {state.invited.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <ul className="min-w-0 flex-1">
            {state.invited.map((w) => <li key={w.inviter} className="break-words text-warn">{L(`⏳ ${w.videos} คลิปจาก ${w.name} รอกดยอมรับ`, `⏳ ${w.videos} video(s) waiting from ${w.name}`)}</li>)}
          </ul>
          <Button size="sm" disabled={busy || !clicks} onClick={() => void send('claims:acceptWaiting', undefined).catch(notConnected)}>{L('ยอมรับเลย', 'Accept now')}</Button>
        </div>
      )}
    </div>
  );
}
