import { useEffect, useRef, useState } from 'react';
import { ClipboardPaste, X } from 'lucide-react';

interface ClipboardPasteAssistProps {
  open: boolean;
  label?: string;
  internalFallback?: string | null;
  onPasteText: (text: string) => void;
  onClose: () => void;
}

export function ClipboardPasteAssist({
  open,
  label = 'Paste here (tap box & choose Paste, or press Ctrl+V)',
  internalFallback,
  onPasteText,
  onClose,
}: ClipboardPasteAssistProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [draft, setDraft] = useState('');

  useEffect(() => {
    if (!open) {
      setDraft('');
      return;
    }
    const timer = window.setTimeout(() => {
      inputRef.current?.focus({ preventScroll: false });
    }, 20);
    return () => window.clearTimeout(timer);
  }, [open]);

  if (!open) return null;

  const preview =
    internalFallback && internalFallback.trim().length > 0
      ? internalFallback.trim().replace(/\s+/g, ' ').slice(0, 26) +
        (internalFallback.trim().length > 26 ? '…' : '')
      : null;

  return (
    <div
      className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--tw-accent)]/60 bg-[var(--tw-panel2)] px-2.5 py-2 text-xs"
      role="region"
      aria-label="Clipboard paste assistant"
    >
      <ClipboardPaste className="w-3.5 h-3.5 text-[var(--tw-accent)] shrink-0" />
      <input
        ref={inputRef}
        type="text"
        value={draft}
        aria-label={label}
        placeholder={label}
        onPaste={(e) => {
          const pasted =
            e.clipboardData?.getData('text/plain') || e.clipboardData?.getData('text') || '';
          if (pasted) {
            e.preventDefault();
            onPasteText(pasted);
            setDraft('');
            onClose();
          }
        }}
        onChange={(e) => {
          const val = e.target.value;
          setDraft(val);
          const inputType = (e.nativeEvent as InputEvent | undefined)?.inputType;
          // Mobile OS clipboard suggestions (Gboard / iOS QuickType) trigger onChange with full text
          if (inputType === 'insertFromPaste' || val.length >= 2) {
            onPasteText(val);
            setDraft('');
            onClose();
          }
        }}
        className="flex-1 min-w-[180px] h-7 rounded-md bg-[var(--tw-bg)] border border-[var(--tw-line2)] px-2.5 text-xs text-[var(--tw-fg)] placeholder:text-[var(--tw-muted)] focus:border-[var(--tw-accent)] focus:outline-none"
      />
      {preview && internalFallback && (
        <button
          type="button"
          onClick={() => {
            onPasteText(internalFallback);
            onClose();
          }}
          className="h-7 px-2.5 rounded-md border border-[var(--tw-line2)] bg-[var(--tw-bg)] text-[11px] font-medium text-[var(--tw-fg)] hover:border-[var(--tw-accent)] whitespace-nowrap"
        >
          Paste copied: &ldquo;{preview}&rdquo;
        </button>
      )}
      <button
        type="button"
        aria-label="Close paste assistant"
        onClick={onClose}
        className="w-7 h-7 rounded-md border border-[var(--tw-line2)] text-[var(--tw-muted)] hover:text-[var(--tw-fg)] grid place-items-center shrink-0"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
