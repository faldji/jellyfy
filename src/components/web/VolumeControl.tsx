import { useT } from '@/i18n';
import { useWebShell } from '@/store/web-shell';
import { useColors } from '@/theme/useColors';

import { IconBtn } from '@/components/web/ui';
import { WebSlider } from '@/components/web/WebSlider';

/** Mute toggle with a slider that expands on hover/focus. Wheel adjusts by 5%; level persists. */
export function VolumeControl({ expandWidth = 104 }: { expandWidth?: number }) {
  const c = useColors();
  const t = useT();
  const volume = useWebShell((s) => s.volume);
  const muted = useWebShell((s) => s.muted);
  const setLevel = useWebShell((s) => s.setVolumeLevel);
  const toggleMute = useWebShell((s) => s.toggleMute);
  const level = muted ? 0 : volume;
  const icon = level === 0 ? 'volume-mute' : level < 0.34 ? 'volume-low' : level < 0.67 ? 'volume-medium' : 'volume-high';

  return (
    <div
      className="jf-vol"
      title={t('web.volumePercent', { percent: Math.round(level * 100) })}
      onWheel={(e) => setLevel((muted ? 0 : volume) + (e.deltaY < 0 ? 0.05 : -0.05))}
      onKeyDown={(e) => {
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          e.stopPropagation();
          setLevel(level + 0.05);
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          e.stopPropagation();
          setLevel(level - 0.05);
        }
      }}
      style={{ display: 'flex', alignItems: 'center' }}>
      <style>{`.jf-vol-slider{width:0;opacity:0;overflow:hidden;transition:width .18s ease,opacity .18s ease;display:flex;align-items:center}
.jf-vol:hover .jf-vol-slider,.jf-vol:focus-within .jf-vol-slider,.jf-vol-slider.drag{width:${expandWidth}px;opacity:1;margin:0 8px 0 2px}`}</style>
      <IconBtn name={icon} label={t('web.withShortcut', { label: t(muted ? 'web.unmute' : 'web.mute'), shortcut: 'M' })} onClick={toggleMute} />
      <div className="jf-vol-slider" style={{ height: 36 }}>
        <div style={{ width: expandWidth, display: 'flex' }}>
          <WebSlider
            label={t('web.volume')}
            value={level}
            max={1}
            onChange={setLevel}
            color={c.accent}
            idleColor={c.text}
            trackColor={c.elevate}
            height={5}
          />
        </div>
      </div>
    </div>
  );
}
