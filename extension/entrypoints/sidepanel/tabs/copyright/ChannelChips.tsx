import { L } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { Icon } from '../../Icon';

interface ChannelChipsProps {
  channels: string[];
  picked: ReadonlySet<string>; // lowercase handles
  text: string; // what is typed and not a chip yet
  label: string;
  onText: (v: string) => void;
  onAdd: (text: string) => void;
  onToggle: (handle: string) => void;
  onForget: (handle: string) => void;
}

// The channels to invite: a tap includes or skips a saved one, × forgets it, Enter or a comma saves
// what is typed.
export function ChannelChips({ channels, picked, text, label, onText, onAdd, onToggle, onForget }: ChannelChipsProps) {
  return (
    <div className="flex flex-col gap-1.5">
      {channels.length > 0 && (
        <div role="group" aria-label={L('ช่องที่บันทึกไว้', 'Saved channels')} className="flex flex-wrap gap-1.5">
          {channels.map((h) => {
            const on = picked.has(h.toLowerCase());
            return (
              <span key={h.toLowerCase()} className={cn('inline-flex max-w-full items-center rounded-full border text-xs', on ? 'border-fg bg-fg text-on-fg' : 'border-line2 text-fg2')}>
                <button type="button" aria-pressed={on} onClick={() => onToggle(h)}
                  className="flex min-h-8 min-w-0 cursor-pointer items-center gap-1 rounded-full pl-3">
                  {on && <span aria-hidden="true">✓</span>}
                  <span className="truncate">{h}</span>
                </button>
                <button type="button" onClick={() => onForget(h)}
                  title={L('ลบออกจากรายการที่บันทึก', 'Forget this channel')}
                  aria-label={L(`ลบ ${h} ออกจากรายการ`, `Forget ${h}`)}
                  className="flex min-h-8 min-w-7 cursor-pointer items-center justify-center rounded-full pr-1.5 opacity-70 hover:opacity-100">
                  <Icon name="x" size={11} />
                </button>
              </span>
            );
          })}
        </div>
      )}
      <input aria-label={label} placeholder={L('เพิ่ม @handle แล้วกด Enter', 'Add @handle, then Enter')} value={text}
        className="h-9 w-full rounded-[10px] border border-line bg-surface px-2.5 text-[13px] text-fg outline-none focus:border-fg3"
        onChange={(e) => (/[,\n]/.test(e.target.value) ? onAdd(e.target.value) : onText(e.target.value))}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
          e.preventDefault();
          onAdd(text);
        }} />
    </div>
  );
}
