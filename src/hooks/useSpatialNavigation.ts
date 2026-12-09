import { useEffect } from 'react';

export type SpatialDirection = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight';

export interface RemoteActionHandlers {
  onBack?: () => boolean | void;
  onPagePrev?: () => void;
  onPageNext?: () => void;
  onOpenSearch?: () => void;
  enabled?: boolean;
}

export function normalizeRemoteKey(e: KeyboardEvent): string {
  const kc = e.keyCode || e.which;
  if (e.key === 'XF86Back' || e.key === 'GoBack' || e.key === 'BrowserBack' || kc === 461 || kc === 10009) {
    return 'Back';
  }
  if (e.key === 'Escape' || kc === 27) return 'Escape';
  if (e.key === 'Backspace' || kc === 8) return 'Backspace';
  if (e.key === 'ArrowLeft' || kc === 37) return 'ArrowLeft';
  if (e.key === 'ArrowUp' || kc === 38) return 'ArrowUp';
  if (e.key === 'ArrowRight' || kc === 39) return 'ArrowRight';
  if (e.key === 'ArrowDown' || kc === 40) return 'ArrowDown';
  if (e.key === 'Enter' || kc === 13 || kc === 23) return 'Enter'; // 23 = Android DPAD_CENTER
  if (e.key === 'PageUp' || e.key === 'ChannelUp' || kc === 33 || kc === 427) return 'ChannelUp';
  if (e.key === 'PageDown' || e.key === 'ChannelDown' || kc === 34 || kc === 428) return 'ChannelDown';
  if (e.key === 'MediaPlayPause' || kc === 179) return 'MediaPlayPause';
  if (e.key === 'MediaPlay' || kc === 415) return 'MediaPlay';
  if (e.key === 'MediaPause' || kc === 19) return 'MediaPause';
  if (e.key === 'MediaFastForward' || kc === 417 || kc === 228) return 'MediaFastForward';
  if (e.key === 'MediaRewind' || kc === 412 || kc === 227) return 'MediaRewind';
  if (e.key === 'MediaTrackNext' || kc === 425 || kc === 176) return 'MediaTrackNext';
  if (e.key === 'MediaTrackPrevious' || kc === 424 || kc === 177) return 'MediaTrackPrevious';
  if (e.key === 'MediaStop' || kc === 413) return 'MediaStop';
  return e.key;
}

function getActiveScopeRoot(): HTMLElement {
  // Always confine D-pad navigation to the highest z-index active modal/overlay
  const modals = Array.from(document.querySelectorAll<HTMLElement>('[data-tv-modal="true"]'));
  if (modals.length > 0) {
    return modals[modals.length - 1];
  }
  return document.body;
}

export function getFocusableElements(root?: HTMLElement): HTMLElement[] {
  const scope = root || getActiveScopeRoot();
  const selector = [
    'button:not(:disabled):not([tabindex="-1"])',
    'input:not(:disabled):not([tabindex="-1"])',
    'a[href]:not([tabindex="-1"])',
    '[tabindex="0"]',
  ].join(', ');

  const nodes = Array.from(scope.querySelectorAll<HTMLElement>(selector));
  const result: HTMLElement[] = [];

  for (const el of nodes) {
    if (el.getAttribute('aria-hidden') === 'true') continue;
    // Skip hidden elements inside collapsed overlays
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.pointerEvents === 'none') {
      continue;
    }
    const rect = el.getBoundingClientRect();
    if (rect.width >= 8 && rect.height >= 8) {
      result.push(el);
    }
  }
  return result;
}

export function moveSpatialFocus(direction: SpatialDirection, customRoot?: HTMLElement): boolean {
  const scope = customRoot || getActiveScopeRoot();
  const focusables = getFocusableElements(scope);
  if (focusables.length === 0) return false;

  const current = document.activeElement as HTMLElement | null;
  if (!current || !scope.contains(current) || !focusables.includes(current)) {
    focusables[0].focus();
    focusables[0].scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    return true;
  }

  const curRect = current.getBoundingClientRect();
  const curCx = curRect.left + curRect.width / 2;
  const curCy = curRect.top + curRect.height / 2;

  let bestEl: HTMLElement | null = null;
  let bestScore = Infinity;

  for (const el of focusables) {
    if (el === current) continue;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;

    const dx = cx - curCx;
    const dy = cy - curCy;

    let primary = 0;
    let secondary = 0;
    let hasAxisOverlap = false;

    if (direction === 'ArrowRight') {
      if (dx <= 6) continue;
      primary = dx;
      secondary = Math.abs(dy);
      hasAxisOverlap = r.bottom > curRect.top + 4 && r.top < curRect.bottom - 4;
    } else if (direction === 'ArrowLeft') {
      if (dx >= -6) continue;
      primary = -dx;
      secondary = Math.abs(dy);
      hasAxisOverlap = r.bottom > curRect.top + 4 && r.top < curRect.bottom - 4;
    } else if (direction === 'ArrowDown') {
      if (dy <= 6) continue;
      primary = dy;
      secondary = Math.abs(dx);
      hasAxisOverlap = r.right > curRect.left + 4 && r.left < curRect.right - 4;
    } else if (direction === 'ArrowUp') {
      if (dy >= -6) continue;
      primary = -dy;
      secondary = Math.abs(dx);
      hasAxisOverlap = r.right > curRect.left + 4 && r.left < curRect.right - 4;
    }

    // Strongly favor elements aligned in the same row/column for predictable TV grid traversal
    const secondaryWeight = hasAxisOverlap ? 1.15 : 2.85;
    const score = primary + secondary * secondaryWeight;

    if (score < bestScore) {
      bestScore = score;
      bestEl = el;
    }
  }

  if (bestEl) {
    bestEl.focus();
    try {
      bestEl.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    } catch {
      bestEl.scrollIntoView();
    }
    return true;
  }
  return false;
}

export function useSpatialNavigation(handlers: RemoteActionHandlers): void {
  useEffect(() => {
    if (handlers.enabled === false) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;

      const key = normalizeRemoteKey(e);
      const active = document.activeElement as HTMLElement | null;
      const isTextInput =
        active &&
        (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable);

      // Allow player or custom capture zone to own navigation keys
      if (active?.closest('[data-tv-capture="true"]')) {
        return;
      }

      if (key === 'Back' || key === 'Escape' || (key === 'Backspace' && !isTextInput)) {
        if (handlers.onBack) {
          const handled = handlers.onBack();
          if (handled) {
            e.preventDefault();
          }
        }
        return;
      }

      // Quick search shortcut '/' when not typing and no modal open
      if (key === '/' && !isTextInput && !document.querySelector('[data-tv-modal="true"]')) {
        if (handlers.onOpenSearch) {
          e.preventDefault();
          handlers.onOpenSearch();
        }
        return;
      }

      // Channel Up / Down or Page Up / Down for fast page turns on TV remote
      if (!document.querySelector('[data-tv-modal="true"]')) {
        if (key === 'ChannelUp' && handlers.onPagePrev) {
          e.preventDefault();
          handlers.onPagePrev();
          return;
        }
        if (key === 'ChannelDown' && handlers.onPageNext) {
          e.preventDefault();
          handlers.onPageNext();
          return;
        }
      }

      if (
        key === 'ArrowUp' ||
        key === 'ArrowDown' ||
        key === 'ArrowLeft' ||
        key === 'ArrowRight'
      ) {
        // Let left/right move cursor inside a text field
        if (isTextInput && (key === 'ArrowLeft' || key === 'ArrowRight')) {
          return;
        }
        e.preventDefault();
        moveSpatialFocus(key);
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [handlers]);
}
