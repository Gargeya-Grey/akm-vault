import type { ReactNode } from "react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { api } from "../api";
import { errorKind, errorText } from "../errors";
import { Icon } from "./Icon";
import { useDialogFocus } from "./useDialogFocus";

interface NoticeProps {
  tone?: "info" | "error" | "ok";
  children: ReactNode;
}

export function Notice({ tone = "info", children }: NoticeProps) {
  return (
    <p
      className={`notice notice-${tone}`}
      role={tone === "error" ? "alert" : "status"}
    >
      <Icon name={tone === "error" ? "alert" : tone === "ok" ? "check" : "info"} />
      {children}
    </p>
  );
}

/** What the reload that a refusal asked for has given so far. It belongs to that refusal only. */
interface Reload {
  of: unknown;
  state: "busy" | "done" | "failed";
  cause?: unknown;
}

/**
 * Why a request of a dialog was refused. It is drawn in the row of the dialog's buttons, so a
 * refusal never looks like a dead button (EU-08).
 *
 * When the vault changed on disk, the text asks for a reload, and the dialog covers the app's own
 * Reload vault button. So the button is here too: it reloads the vault and leaves the dialog, and
 * what was typed in it, as they are (EU-06).
 */
export function FormError({ error, onReloaded }: { error: unknown; onReloaded?: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [last, setLast] = useState<Reload | null>(null);
  const reload = last?.of === error ? last : null;

  // The row of a drawer is sticky, so it is always in sight. The row of a small dialog may be below.
  useLayoutEffect(() => { box.current?.closest(".dialog-actions")?.scrollIntoView?.({ block: "nearest" }); }, [error]);

  async function run() {
    setLast({ of: error, state: "busy" });
    try {
      await api.reload();
    } catch (cause) {
      setLast({ of: error, state: "failed", cause });
      return;
    }
    // The button goes away now. Its focus moves to the next step, unless the person went on already.
    if (document.activeElement === document.body || box.current?.contains(document.activeElement)) {
      const dialog = box.current?.closest<HTMLElement>("[role=dialog]");
      (dialog?.querySelector<HTMLElement>("[type=submit]") ?? dialog)?.focus();
    }
    setLast({ of: error, state: "done" });
    onReloaded?.();
  }

  const busy = reload?.state === "busy";
  return (
    <div className="form-error" ref={box}>
      {reload?.state === "done" ? (
        <Notice tone="ok">The vault is reloaded. You can try again now.</Notice>
      ) : (
        <>
          <Notice tone="error">{errorText(reload?.state === "failed" ? reload.cause : error)}</Notice>
          {errorKind(error) === "changedOnDisk" && (
            <button type="button" className="btn-secondary" onClick={() => void run()} disabled={busy} aria-busy={busy || undefined}>
              {busy ? "Reloading…" : "Reload vault"}
            </button>
          )}
        </>
      )}
    </div>
  );
}

interface ConfirmProps {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  busy?: boolean;
  destructive?: boolean;
  /** Why the last try was refused, or null. */
  error?: unknown;
  /** The dialog reloaded the vault, so what the view read before is old. */
  onReloaded?: () => void;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  busy = false,
  destructive = true,
  error = null,
  onReloaded,
  onConfirm,
  onCancel,
}: ConfirmProps) {
  const dialogRef = useDialogFocus<HTMLDivElement>();
  const titleId = useId();
  const bodyId = useId();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onCancel();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busy, onCancel]);

  return (
    <div
      className="overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onCancel();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="confirm raised"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
      >
        <h2 id={titleId}>{title}</h2>
        <div className="confirm-body" id={bodyId}>{children}</div>
        <div className="dialog-actions">
          {error !== null && <FormError error={error} onReloaded={onReloaded} />}
          <button
            type="button"
            className="text-button"
            onClick={onCancel}
            disabled={busy}
          >
            Cancel
          </button>
          <button
            type="button"
            className={destructive ? "btn-danger" : "btn"}
            onClick={onConfirm}
            disabled={busy}
            aria-busy={busy || undefined}
          >
            {busy ? "Working…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
