import { useEffect } from 'react';

import { useFavoriteMutation } from '@/api/hooks';
import { isBrowserFullscreen } from '@/lib/browser-fullscreen';
import { usePlayer } from '@/store/player';
import { useWebShell } from '@/store/web-shell';
import { useColors } from '@/theme/useColors';

export const SHORTCUTS: { keys: string; label: string }[] = [
  { keys: 'Space', label: 'Play / pause' },
  { keys: '← / →', label: 'Seek 5 seconds' },
  { keys: 'Shift + ← / →', label: 'Previous / next track' },
  { keys: '/  or  Ctrl K', label: 'Search' },
  { keys: 'Q', label: 'Toggle queue' },
  { keys: 'F', label: 'Toggle browser full screen' },
  { keys: '↑ / ↓', label: 'Volume' },
  { keys: 'M', label: 'Mute' },
  { keys: 'S', label: 'Shuffle' },
  { keys: 'R', label: 'Repeat' },
  { keys: 'L', label: 'Like current song' },
  { keys: '[', label: 'Collapse sidebar' },
  { keys: '?', label: 'Show shortcuts' },
  { keys: 'Esc', label: 'Close overlay' },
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
        <div style={{ fontSize: 18, fontWeight: 800, marginBottom: 12 }}>Keyboard shortcuts</div>
        {SHORTCUTS.map((s) => (
          <div key={s.keys} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0' }}>
            <span style={{ color: c.textSub }}>{s.label}</span>
            <span style={{ fontFamily: 'ui-monospace, monospace', background: c.elevate, borderRadius: 4, padding: '1px 8px', fontSize: 12 }}>{s.keys}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
