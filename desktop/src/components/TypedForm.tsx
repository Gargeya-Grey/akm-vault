import { useEffect, useId, useRef, useState } from "react";
import type { ClipboardEvent, MouseEvent, RefObject } from "react";

/**
 * What every form with typed text shares: Add, Edit, Rotate and Import. One rule: what a person
 * typed or pasted stays as it is until they drop it, the request succeeds, or AKM locks. The text
 * of an import is not masked, so it also goes when the window hides.
 */

interface Closing {
  /** A field differs from its first value. */
  typed: boolean;
  /** A request runs, so nothing may hide its form. */
  busy: boolean;
  onClose: () => void;
  open?: boolean;
}

/**
 * How such a form closes (EU-07). Escape and a click outside close an untouched form at once. With
 * typed text, a click outside does nothing and Escape asks first.
 */
export function useFormClose(dialog: RefObject<HTMLElement | null>, { typed, busy, onClose, open = true }: Closing) {
  const [asked, setAsked] = useState(false);
  const asking = asked && typed && !busy;
  const before = useRef<Element | null>(null);

  useEffect(() => { if (!asking) setAsked(false); }, [asking]);

  function keep() {
    setAsked(false);
    // The question took the place of the buttons, so a button that had the focus is gone.
    const field = before.current;
    (field instanceof HTMLElement && dialog.current?.contains(field) ? field : dialog.current)?.focus();
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || busy) return;
      if (!typed) onClose();
      else if (asking) keep();
      else { before.current = document.activeElement; setAsked(true); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, typed, busy, asking, onClose]);

  return {
    onOutside: (event: MouseEvent<HTMLElement>) => {
      if (event.target === event.currentTarget && !busy && !typed) onClose();
    },
    /** The question, to draw in place of the form's buttons. Null when AKM does not ask. */
    question: asking ? <DiscardQuestion onKeep={keep} onDiscard={onClose} /> : null,
  };
}

function DiscardQuestion({ onKeep, onDiscard }: { onKeep: () => void; onDiscard: () => void }) {
  const id = useId();
  return (
    <div className="discard-question" role="group" aria-labelledby={id}>
      <p id={id}>Discard what you typed?</p>
      <button type="button" className="text-button" onClick={onDiscard}>Discard</button>
      <button type="button" className="btn" onClick={onKeep} autoFocus>Keep editing</button>
    </div>
  );
}

interface SecretFieldProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
  describedBy?: string;
}

/**
 * The masked field for a new secret. A password field holds one line, and the browser turns the line
 * breaks of a pasted private key into spaces. So a paste of several lines goes into the value as it
 * is, and the field takes no typing until it is cleared or pasted again (EU-01).
 */
export function SecretField({ id, value, onChange, disabled, placeholder, describedBy }: SecretFieldProps) {
  const input = useRef<HTMLInputElement>(null);
  const linesId = useId();
  const several = value.includes("\n");

  function onPaste(event: ClipboardEvent<HTMLInputElement>) {
    // The line breaks of the Windows clipboard, as a text area reads them.
    const pasted = event.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n");
    if (pasted === "" || (!several && !pasted.includes("\n"))) return; // The browser pastes one line right.
    event.preventDefault();
    // A break around one line came with the copy. A break after several lines belongs to a key file.
    const line = pasted.replace(/^\n+|\n+$/g, "");
    const text = line.includes("\n") ? pasted : line;
    const { selectionStart, selectionEnd } = event.currentTarget;
    onChange(several ? text : value.slice(0, selectionStart ?? value.length) + text + value.slice(selectionEnd ?? value.length));
  }

  return (
    <>
      <div className={several ? "path-row" : undefined}>
        <input
          ref={input}
          id={id}
          type="password"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onPaste={onPaste}
          readOnly={several}
          placeholder={placeholder}
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          aria-describedby={[describedBy, several && linesId].filter(Boolean).join(" ") || undefined}
        />
        {several && (
          <button type="button" className="btn-secondary" onClick={() => { onChange(""); input.current?.focus(); }} disabled={disabled}>
            Clear
          </button>
        )}
      </div>
      {several && <p className="field-note" id={linesId} role="status">{value.replace(/\n$/, "").split("\n").length} lines, kept as you pasted them.</p>}
    </>
  );
}
