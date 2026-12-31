import { useEffect, useRef, useState } from 'react';

import type { SessionInfo } from '@/api/types';
import { IconBtn } from '@/components/web/ui';
import { useT } from '@/i18n';
import { returnToThisDevice } from '@/playback/cast';
import { sessionDeviceLabel } from '@/playback/device-target';
import { useCast } from '@/store/cast';
import { usePlayer } from '@/store/player';
import { useSettings } from '@/store/settings';
import { useColors } from '@/theme/useColors';

/** Device picker for the player bar. Hidden unless "Play on another device" is on. */
export function CastPicker() {
  const c = useColors();
  const t = useT();
  const enabled = useSettings((s) => s.remoteControlEnabled);
  const target = useCast((s) => s.target);
  const hasQueue = usePlayer((s) => s.queue.length > 0);
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<SessionInfo[] | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setList(null);
    void usePlayer
      .getState()
      .targetSessions()
      .then((rows) => {
        if (!cancelled) setList(rows);
      });
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      cancelled = true;
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!enabled) return null;

  const row = (key: string, label: string, sub: string | null, active: boolean, onClick: () => void) => (
    <button
      key={key}
      type="button"
      className="jf-focus jf-btn"
      onClick={() => {
        setOpen(false);
        onClick();
      }}
      style={{
        width: '100%',
        justifyContent: 'flex-start',
        gap: 10,
        padding: '8px 12px',
        borderRadius: 6,
        textAlign: 'left',
        color: active ? c.accent : c.text,
        fontSize: 13,
        fontWeight: active ? 700 : 500,
      }}>
      <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0, maxWidth: '100%', alignItems: 'flex-start' }}>
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 220 }}>{label}</span>
        {sub ? (
          <span style={{ fontSize: 11, color: c.textMuted, fontWeight: 400, maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {sub}
          </span>
        ) : null}
      </span>
    </button>
  );

  return (
    <div ref={box} style={{ position: 'relative' }}>
      <IconBtn
        name="monitor-speaker"
        label={target ? t('web.cast.playingOn', { device: target.label }) : t('common.connectDevice')}
        active={Boolean(target) || open}
        onClick={() => setOpen((v) => !v)}
      />
      {open ? (
        <div
          role="menu"
          aria-label={t('web.cast.devices')}
          style={{
            position: 'absolute',
            right: 0,
            bottom: 44,
            width: 260,
            padding: 6,
            borderRadius: 10,
            background: c.elevate,
            border: `1px solid ${c.hairline}`,
            boxShadow: '0 8px 24px rgba(0,0,0,.4)',
            zIndex: 50,
          }}>
          <div style={{ padding: '6px 12px 4px', fontSize: 11, fontWeight: 700, letterSpacing: 0.6, textTransform: 'uppercase', color: c.textMuted }}>
            {t('web.cast.playOn')}
          </div>
          {row('here', t('common.thisDevice'), t(target ? 'web.cast.moveHere' : 'web.cast.playingHere'), !target, () => {
            if (target) void returnToThisDevice();
          })}
          {list == null ? (
            <div style={{ padding: '8px 12px', fontSize: 12, color: c.textMuted }}>{t('web.cast.searching')}</div>
          ) : list.length === 0 ? (
            <div style={{ padding: '8px 12px', fontSize: 12, color: c.textMuted }}>{t('web.cast.none')}</div>
          ) : (
            list.map((entry) =>
              row(
                entry.id ?? sessionDeviceLabel(entry),
                sessionDeviceLabel(entry),
                entry.nowPlayingItem?.name ?? null,
                target?.id === entry.id,
                () => {
                  if (!hasQueue) return;
                  void usePlayer.getState().playOnDevice(entry);
                },
              ),
            )
          )}
          {!hasQueue ? (
            <div style={{ padding: '6px 12px', fontSize: 11, color: c.textMuted }}>{t('web.cast.playFirst')}</div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
