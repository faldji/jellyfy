import { LyricsPanel } from '@/components/web/NowPlayingView';
import { IconBtn } from '@/components/web/ui';
import { WEB_PLAYER_BAR_HEIGHT } from '@/constants/theme';
import { useT } from '@/i18n';
import { usePlayer } from '@/store/player';
import { useWebShell } from '@/store/web-shell';
import { useColors } from '@/theme/useColors';

/** Right-hand overlay with synced lyrics, mirroring the queue drawer. Click outside or Esc closes it. */
export function LyricsDrawer() {
  const c = useColors();
  const t = useT();
  const open = useWebShell((s) => s.lyricsOpen);
  const setOpen = useWebShell((s) => s.setLyricsOpen);
  const currentId = usePlayer((s) => s.current?.id);
  if (!open) return null;

  return (
    <div style={{ position: 'fixed', inset: 0, bottom: WEB_PLAYER_BAR_HEIGHT, zIndex: 900 }}>
      <div style={{ position: 'absolute', inset: 0 }} onMouseDown={() => setOpen(false)} />
      <div
        className="jf-text"
        style={{
          position: 'absolute',
          top: 8,
          right: 8,
          bottom: 8,
          width: 420,
          maxWidth: 'calc(100vw - 16px)',
          background: c.bg,
          border: `1px solid ${c.hairline}`,
          borderRadius: 14,
          boxShadow: '0 20px 60px rgba(0,0,0,0.55)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 12px 4px 20px' }}>
          <span style={{ color: c.text, fontSize: 18, fontWeight: 800, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t('common.lyrics')}</span>
          <IconBtn name="close" label={t('web.withShortcut', { label: t('common.close'), shortcut: 'Esc' })} onClick={() => setOpen(false)} />
        </div>
        <div className="jf-scroll" style={{ flex: 1, overflowY: 'auto', padding: '0 12px 16px' }}>
          {currentId ? <LyricsPanel id={currentId} /> : null}
        </div>
      </div>
    </div>
  );
}
