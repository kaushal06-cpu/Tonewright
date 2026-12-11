const CLIPBOARD_STORAGE_KEY = 'tonewright-last-clip';
let memoryClipboard: string | null = null;

export function saveInternalClipboard(text: string): void {
  if (!text) return;
  memoryClipboard = text;
  try {
    sessionStorage.setItem(CLIPBOARD_STORAGE_KEY, text);
  } catch {
    // Ignore storage quota / private mode restrictions
  }
}

export function getLastAppClipboard(): string | null {
  if (memoryClipboard) return memoryClipboard;
  try {
    const stored = sessionStorage.getItem(CLIPBOARD_STORAGE_KEY);
    if (stored) {
      memoryClipboard = stored;
      return stored;
    }
  } catch {
    // Ignore storage restrictions
  }
  return null;
}

export async function writeClipboardText(text: string): Promise<boolean> {
  if (!text) return false;
  saveInternalClipboard(text);

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }

  if (typeof document !== 'undefined') {
    const activeEl = document.activeElement as HTMLElement | null;
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'true');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    ta.style.top = '0';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    try {
      ta.focus({ preventScroll: true });
      ta.select();
      ta.setSelectionRange(0, text.length);
      const ok = document.execCommand('copy');
      return ok;
    } catch {
      return false;
    } finally {
      document.body.removeChild(ta);
      activeEl?.focus?.({ preventScroll: true });
    }
  }

  return false;
}

export interface ClipboardReadResult {
  text: string | null;
  status: 'ok' | 'empty' | 'blocked';
  internalFallback: string | null;
}

export async function readClipboardText(): Promise<ClipboardReadResult> {
  const internalFallback = getLastAppClipboard();

  if (typeof navigator !== 'undefined' && navigator.clipboard) {
    if (typeof navigator.clipboard.readText === 'function') {
      try {
        const txt = await navigator.clipboard.readText();
        if (txt && txt.length > 0) {
          return { text: txt, status: 'ok', internalFallback };
        }
        // Some browsers return empty string from readText() for rich clipboard items
        if (typeof navigator.clipboard.read === 'function') {
          try {
            const items = await navigator.clipboard.read();
            for (const item of items) {
              if (item.types.includes('text/plain')) {
                const blob = await item.getType('text/plain');
                const plain = await blob.text();
                if (plain && plain.length > 0) {
                  return { text: plain, status: 'ok', internalFallback };
                }
              }
            }
          } catch {
            // Ignore secondary read failure
          }
        }
        return { text: null, status: 'empty', internalFallback };
      } catch {
        // Blocked by browser permission or iframe Permissions-Policy
      }
    }

    if (typeof navigator.clipboard.read === 'function') {
      try {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          if (item.types.includes('text/plain')) {
            const blob = await item.getType('text/plain');
            const plain = await blob.text();
            if (plain && plain.length > 0) {
              return { text: plain, status: 'ok', internalFallback };
            }
          }
        }
        return { text: null, status: 'empty', internalFallback };
      } catch {
        // Blocked
      }
    }
  }

  return { text: null, status: 'blocked', internalFallback };
}
