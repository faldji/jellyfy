import { useEffect } from 'react';

import { useFavoriteMutation } from '@/api/hooks';
import { useT, type MessageKey } from '@/i18n';
import { isBrowserFullscreen } from '@/lib/browser-fullscreen';
import { usePlayer } from '@/store/player';
import { useWebShell } from '@/store/web-shell';
import { useColors } from '@/theme/useColors';

export const SHORTCUTS: { keys: string; keysLabel?: MessageKey; label: MessageKey }[] = [
  { keys: 'Space', keysLabel: 'web.keys.space', label: 'web.shortcuts.playPause' },
  { keys: '← / →', label: 'web.shortcuts.seek' },
  { keys: 'Shift + ← / →', keysLabel: 'web.keys.shiftArrows', label: 'web.shortcuts.previousNext' },
  { keys: '/  or  Ctrl K', keysLabel: 'web.keys.search', label: 'common.search' },
  { keys: 'Q', label: 'web.shortcuts.queue' },
  { keys: 'F', label: 'web.shortcuts.fullScreen' },
  { keys: '↑ / ↓', label: 'web.volume' },
  { keys: 'M', label: 'web.shortcuts.mute' },
  { keys: 'S', label: 'common.shuffle' },
  { keys: 'R', label: 'common.repeat' },
  { keys: 'L', label: 'web.shortcuts.like' },
  { keys: '[', label: 'web.sidebar.collapse' },
  { keys: '?', label: 'web.shortcuts.help' },
  { keys: 'Esc', label: 'web.shortcuts.close' },
];

function typing(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
}

export function useWebShortcuts() {
  const favorite = useFavoriteMutation();
  const { mutate } = favorite;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const shell = useWebShell.getState();
      const player = usePlayer.getState();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        shell.setPaletteOpen(!shell.paletteOpen);
        return;
      }
      if (e.key === 'Escape') {
        if (shell.shortcutsOpen) shell.setShortcutsOpen(false);
        else if (shell.nowPlayingOpen) shell.setNowPlayingOpen(false);
        else if (shell.queueOpen) shell.setQueueOpen(false);
        else if (shell.lyricsOpen) shell.setLyricsOpen(false);
        return;
      }
      if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey || shell.paletteOpen) return;
      switch (e.key) {
        case ' ':
          // A focused button would also activate on Space.
          if ((e.target as HTMLElement).tagName === 'BUTTON') return;
          e.preventDefault();
          void player.togglePlay();
          break;
        case 'ArrowRight':
          e.preventDefault();
          if (e.shiftKey) void player.userNext();
          else void player.seek(Math.min(player.duration, player.position + 5));
          break;
        case 'ArrowLeft':
          e.preventDefault();
          if (e.shiftKey) void player.previous();
          else void player.seek(Math.max(0, player.position - 5));
          break;
        case '/':
          e.preventDefault();
          shell.setPaletteOpen(true);
          break;
        case '?':
          shell.setShortcutsOpen(!shell.shortcutsOpen);
          break;
        case '[':
          shell.toggleSidebar();
          break;
        case 'ArrowUp':
        case 'ArrowDown':
          if ((e.target as HTMLElement).getAttribute?.('role') === 'slider') return;
          e.preventDefault();
          shell.setVolumeLevel((shell.muted ? 0 : shell.volume) + (e.key === 'ArrowUp' ? 0.05 : -0.05));
          break;
        case 'm':
          shell.toggleMute();
          break;
        case 'f':
          if (player.current) shell.toggleNowPlayingFullscreen();
          break;
        case 'q':
          shell.toggleQueue();
          break;
        case 's':
          void player.toggleShuffle();
          break;
        case 'r':
          player.cycleRepeat();
          break;
        case 'l':
          if (player.current) mutate({ item: player.current, favorite: !player.current.userData?.isFavorite });
          break;
      }
    };
    document.addEventListener('keydown', onKey);
    const onFsChange = () => {
      const shell = useWebShell.getState();
      if (!isBrowserFullscreen() && shell.nowPlayingFullscreen) shell.setNowPlayingFullscreen(false);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
    };
  }, [mutate]);
}

export function ShortcutsHelp() {
  const c = useColors();
  const t = useT();
  const open = useWebShell((s) => s.shortcutsOpen);
  const setOpen = useWebShell((s) => s.setShortcutsOpen);
  if (!open) return null;
  return (
    <div
      style={{ position: 'fixed', inset: 0, zIndex: 1100, background: c.overlay, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
      onMouseDown={() => setOpen(false)}>
      <div
        onMouseDown={(e) => e.stopPropagation()}
        style={{ width: 420, maxWidth: 'calc(100vw - 32px)', background: c.bg, border: `1px solid ${c.hairline}`, borderRadius: 14, padding: 20, color: c.text, font: '14px system-ui, sans-serif' }}>
        <div style={{ fontSize: 18, fontWeight: 800, marginBottom: 12 }}>{t('web.shortcuts.title')}</div>
        {SHORTCUTS.map((s) => (
          <div key={s.keys} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, padding: '6px 0' }}>
            <span style={{ color: c.textSub, minWidth: 0 }}>{t(s.label)}</span>
            <span style={{ flexShrink: 0, whiteSpace: 'pre', fontFamily: 'ui-monospace, monospace', background: c.elevate, borderRadius: 4, padding: '1px 8px', fontSize: 12 }}>{s.keysLabel ? t(s.keysLabel) : s.keys}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
