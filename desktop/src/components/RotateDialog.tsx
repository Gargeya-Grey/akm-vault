import { useId, useState } from "react";
import { api } from "../api";
import { useKeyRowFacts } from "../rowFacts";
import type { KeyView, RotationReceipt } from "../types";
import { KeyTarget } from "./FactList";
import { FormError } from "./Notice";
import { SecretField, useFormClose } from "./TypedForm";
import { useDialogFocus } from "./useDialogFocus";

interface Props {
  item: KeyView;
  onRotated: (receipt: RotationReceipt) => void;
  /** The list of keys may be old: the request failed, and its reply may have been lost after native code rotated, or the dialog reloaded the vault. */
  onStale?: () => void;
  onClose: () => void;
}

/**
 * Replaces the secret of one key. The dialog cannot be closed while the request runs, so a
 * cancel never hides a request that may still commit. The typed value stays, masked, after a
 * refusal: many providers show a new secret once (EU-05). It goes when the request succeeds, when
 * the dialog closes and when AKM locks.
 */
export function RotateDialog({ item, onRotated, onStale, onClose }: Props) {
  const dialogRef = useDialogFocus<HTMLDivElement>();
  const titleId = useId();
  const fieldId = useId();
  const targetId = useId();
  const facts = useKeyRowFacts(item);
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const close = useFormClose(dialogRef, { typed: secret !== "", busy, onClose });

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!secret) {
      setError("Paste the new secret value.");
      document.getElementById(fieldId)?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const receipt = await api.rotate(item.id, secret);
      setSecret("");
      onRotated(receipt);
    } catch (cause) {
      setError(cause);
      onStale?.();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="overlay"
      role="presentation"
      onMouseDown={close.onOutside}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="confirm raised"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={targetId}
      >
        <h2 id={titleId}>Rotate secret</h2>
        <form onSubmit={submit}>
          <div className="confirm-body">
            <p>
              Store the new secret for <strong><bdi>{facts.title}</bdi></strong>. The old secret stays in the
              vault history. This does not change the secret at the provider: create the new
              secret there first.
            </p>
            <KeyTarget facts={facts} id={targetId} />
          </div>
          <div className="field">
            <label htmlFor={fieldId}>New secret</label>
            <SecretField id={fieldId} value={secret} onChange={setSecret} disabled={busy} />
          </div>
          <div className="dialog-actions">
            {error !== null && <FormError error={error} onReloaded={onStale} />}
            {close.question ?? (
              <>
                <button type="button" className="text-button" onClick={onClose} disabled={busy}>
                  Cancel
                </button>
                <button type="submit" className="btn" disabled={busy} aria-busy={busy || undefined}>
                  {busy ? "Rotating…" : "Rotate secret"}
                </button>
              </>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
