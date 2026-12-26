# Review of end-user fix round 1

- Model: Codex GPT-6.1 Sol, effort max ([REVIEWING.md](../REVIEWING.md)). One reviewer, in its own checkout.
- Reviewed range: `f77985e..c3953cc` on `fix/end-user-round-1` (EU-01 to EU-09 of the [end-user review](2026-12-26-end-user-review.md)).
- Build hashes: none. The reviewer ran selected tests and probes, and checked no build.
- Date: 2026-12-26.
- Result under the pass rule: **fail** (2 P2, 1 P3). The fixes of EU-01, EU-02, EU-04 and EU-06 to EU-09 held; those of EU-03 and EU-05 were not complete. This review is not a score.

The text below is the reviewer's, unchanged. The rows are in [FINDINGS.md](../FINDINGS.md), "Review of end-user fix round 1".

---

## 1. Ranked findings

1. **P2 — The replacement confirmation can disclose part of a multiline secret.**  
   Location: `crates/akm-core/src/dotenv.rs:176`, `desktop/src-tauri/src/commands.rs:1087`.

   Save over a file containing:

   ~~~dotenv
   KEPT=`fake first line
   FAKE_PRIVATE_FRAGMENT=hidden`
   ~~~

   Node reads this as one variable, `KEPT`. AKM’s `lost` instead returns `FAKE_PRIVATE_FRAGMENT` as a variable name. The replacement confirmation then displays that fragment of the value while claiming that values are not shown.

   **Evidence:** reproduced with the reviewed Rust parser and Node’s parser. A Python escaped-single-quote multiline value reproduced the same mistake. The route from `Lost.names` to the native window was verified by inspection; no real window was opened.

   **Closing test:** extend the native `eu03` tests with both dialects. Assert that no value fragment reaches the confirmation or error text, and that Cancel preserves the original bytes. Ambiguous syntax should produce the existing generic whole-file question.

2. **P2 — A native “locked” refusal retains the new rotation secret.**  
   Location: `desktop/src/components/RotateDialog.tsx:50`.

   Enter a new secret and let `key_rotate` reject with `{ kind: "locked", message: "The vault is locked." }` before the lock event or next status arrives. The catch retains the secret like an ordinary save refusal. It remains in the password field until another signal removes the dialog.

   **Evidence:** reproduced through `App` with a mocked native boundary. The field still contained `fake-new-secret-value` after the locked reply. The same probe passed when only `RotateDialog` was replaced with its `f77985e` version.

   This makes the revised lock-clearing promise in `docs/design/unit2.md` incomplete.

   **Closing test:** deliver a matching native locked refusal before its event/status and assert immediate disposal of the typed secret. Keep the existing tests proving retention after an ordinary save refusal and protection of a newer session from an older reply.

3. **P3 — The current-state handoff still describes the earlier half-finished implementation.**  
   Location: `docs/STATE.md:8`, `docs/STATE.md:215`.

   It says that no Rust code changed and directs the next worker to implement EU-02, EU-03, EU-04 and EU-09. Those changes are already present at the reviewed commit. Line 217 also directs work to correct publication documents that this unit has corrected.

   **Evidence:** inspection against the diff and FINDINGS rows.

   **Closing check:** update the status and next action to the final source, actual check results and unresolved review findings; cross-check the handoff against FINDINGS and the commit history.

## 2. Source acceptance: NO

**Fail under the pass rule:** findings 1 and 2 are established P2 defects.

Reviewed `c3953cc30d2e481195c5fde34c917104b54a188a` against `f77985e`. Checked every in-scope earlier P2: **EU-01, EU-02, EU-03, EU-04, EU-05, EU-06, EU-07, EU-08 and EU-09**.

- **EU-03 and EU-05:** partly fixed; the blockers above remain.
- **EU-01, EU-06, EU-07, EU-08 and EU-09:** source and focused page tests support the fixes. Browser geometry was inspected in the tests, not independently executed.
- **EU-02:** 2,380 generated values round-tripped through the reviewed writer/parser. All 1,612 values left unnamed by `read_differently` were read correctly by Python-dotenv, Node’s environment-file parser and dotenv in this probe.
- **EU-04:** checked the native detector, cache, session checks and polling callers. The focused page tests covered notice persistence, reload, obsolete replies and a slow response.

The four focused page files passed **63 tests**. The additional lock-refusal regression failed on the reviewed component and passed on the original component.

## 3. Work unit complete: NO

Source acceptance failed. No build hash was supplied or verified.

The author’s concurrent full checks were not awaited or independently validated. The changed workflows were not proved on a rebuilt native desktop app, including the replacement confirmation and its default button, the external-change notice and multiline secret entry.

## 4. What the review did not cover

EU-10 through EU-34 were excluded and are not reported again.

No full build or suite, browser run, installer, real clipboard, OS-session test, real AKM window or owner-data access occurred. Native window rendering and Windows event delivery remain unproved. The parser probes do not establish complete memory zeroization or compatibility with every dotenv reader.

The checkout remained unchanged. All temporary probe files were deleted, and the probe processes finished.
