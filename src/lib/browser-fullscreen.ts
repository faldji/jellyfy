type FsDoc = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> };
type FsEl = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> };

const doc = (): FsDoc | null => (typeof document === 'undefined' ? null : (document as FsDoc));

export function isBrowserFullscreen(): boolean {
  const d = doc();
  return Boolean(d && (d.fullscreenElement || d.webkitFullscreenElement));
}

/** Resolves true when the browser entered real fullscreen; false when unsupported or rejected. */
export async function enterBrowserFullscreen(): Promise<boolean> {
  const d = doc();
  if (!d) return false;
  const el = d.documentElement as FsEl;
  try {
    if (el.requestFullscreen) await el.requestFullscreen();
    else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen();
    else return false;
    return true;
  } catch {
    return false;
  }
}

export async function exitBrowserFullscreen(): Promise<void> {
  const d = doc();
  if (!d || !isBrowserFullscreen()) return;
  try {
    if (d.exitFullscreen) await d.exitFullscreen();
    else if (d.webkitExitFullscreen) await d.webkitExitFullscreen();
  } catch {
    // Already left fullscreen.
  }
}
