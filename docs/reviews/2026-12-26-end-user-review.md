# End-user review, 26 December 2026

- Reviewer: Claude Opus 5.6, one reviewer, at the owner's direct request in chat. It is not the model that [REVIEWING.md](../REVIEWING.md) names, so this review is not a unit review, not a full review and not a gate.
- Reviewed commit: `f77985e`. Its product code equals `168dbca`, the builds under test ([STATE.md](../STATE.md)).
- Question: what stops or hurts a real person who keeps API keys in AKM every day? The earlier reviews asked whether the code keeps its own contracts.
- Result: **15 P2 and 19 P3 findings, all open.** No product code changed. The rows, with the code references and the closing tests, are EU-01 to EU-34 in [FINDINGS.md](../FINDINGS.md).
- No score. The measured score stays 91.75/100 ([third full review](2026-11-14-full-review-3.md)).
- **Not for a public pull request while the findings are open.** [SECURITY.md](../../SECURITY.md) forbids that, and the repository was found public on the day of this review (EU-35). Later that day the owner decided that it stays public. So this review goes out together with the fixes of EU-01 to EU-09; SECURITY.md sends readers to [FINDINGS.md](../FINDINGS.md) for the defects that stay open.

## The intention, as the documents state it

AKM keeps a person's API keys in one encrypted KeePass file on their own Windows computer, and gives one project's keys to one program. No account, no server, no lock-in. The destination: the owner uses the desktop app every day for their own keys, and later another person can get AKM and trust it.

So each finding has one measure: does the right secret reach the right place, does nothing that the person typed or stored get lost, and does the person know what happened?

## What was run

Fake data only. No real window, no clipboard, no native dialog, no Windows lock, and none of the app's own folders.

- The project's own checks on a copy of the commit: Rust 716 passed, page 788 passed, browser 196 passed, 0 failed. **So all 34 findings pass through about 1,700 tests.**
- The built page in headless Edge with a mocked native side: 44 scenarios, the main ones with real mouse coordinates and typed text, at 900 x 620, 1180 x 800 and 1920 x 1000.
- The release CLI on fake vaults, and its export read back by six programs that developers use.
- Probes inside the Rust core and the native export code.
- KeePassXC 2.8.0 for vaults that another program made.

The probe scripts, results and ten screenshots are in `<archive>\2026-12-26-end-user-review\`.

## Five causes behind the 34 findings

| Cause | Findings | One sentence |
|---|---|---|
| **A. What a person typed or pasted is changed or thrown away** | EU-01, 05, 06, 07, 22, 24 | The forms protect the secret from everyone, also from the person who is saving it. |
| **B. AKM knows about a problem, and says it where nobody looks, or not at all** | EU-08, 09, 13, 14, 15, 17, 18, 23, 25, 26, 33 | The refusal is correct; the person sees a dead button, an empty list or a message that is already gone. |
| **C. The `.env` file follows AKM's rules, not the rules of the tools that read and write it** | EU-02, 03, 10, 16 | The format was checked against one reader with one setting. |
| **D. A secret leaves on a path that AKM does not guard** | EU-11, 12 | AKM's own Copy button is careful. Paste-only import and Ctrl+C on shown text go around it. |
| **E. An open app trusts its old copy** | EU-04 | Writes are checked against the file; reads are not. |

The rest (EU-19 to 21, 27 to 32, 34) are single places in the page, the CLI or the documents.

The process has one cause of its own. Every review so far read the code against the contracts. None started from a person with their own `.env` files, a private key to paste, and a vault on a synced drive.

## Evidence for the P2 findings

| ID | What a person does, and what happens |
|---|---|
| EU-01 | Pastes a private key into Add, Edit or Rotate. AKM stores it on one line: the line breaks became spaces. No message. The key fails later, at the provider. Seen in Add and Rotate with inserted text; Edit has the same field. |
| EU-02 | Saves `.env` for a Node project. A secret that holds a double quote or a backslash reaches the program wrong. A JSON service-account key arrives as `{\`. See the table below. |
| EU-03 | Chooses the project's existing `.env` in the save window and accepts Windows' "replace" question. The file had `PORT`, `NODE_ENV`, `FEATURE_X` and another secret. It now has only AKM's line, and no copy stayed in the folder. |
| EU-04 | Rotates and then deletes a key on a second computer. The app that is still open on the first one reveals, copies and exports the old secret, with no warning. |
| EU-05 | Rotates a key and the save fails (for example, a sync client changed the file). The new secret is gone from the field. Many providers show a new secret once. |
| EU-06 | Reads "Reload before trying again" in the Add form. The Reload button is behind the form. One click on it closes the form, reloads nothing, and everything typed is gone. |
| EU-07 | Fills in the Add or the Import form and clicks beside it, or presses Escape. The form closes with no question, and the text is gone. |
| EU-08 | Selects **Add key** with something missing or refused. Nothing visible happens. The message is 253 to 633 px below the edge of the window, the form does not scroll, and the focus stays on the button. True at all three window sizes, also at 1920 x 1000. |
| EU-09 | Opens AKM while the drive with the vault is not connected or not yet synced. The screen says "Start a vault" and offers **Create vault** at the same path. Nothing says that the known vault is missing. |
| EU-10 | Imports a normal `.env` file. AKM refused 9 of 12 sample files (written from the common templates of Laravel, Django, Firebase, Express, Expo and others), each as a whole, one error at a time, for an empty value, a lower-case name or a name such as `STATIC_ROOT`. |
| EU-11 | Wants to import. The only way is to open the file in an editor, copy every secret of the project to the ordinary clipboard and paste it. AKM's own copy asks Windows to keep a secret out of the clipboard history; this route cannot. Nothing says afterwards that the plain file is still there. |
| EU-12 | Selects **Reveal**, marks the text and presses Ctrl+C, or uses the right-click menu. That copy has no exclusion from clipboard history, no clearing after 30 seconds and no copy record in Activity. The export preview is the same. |
| EU-13 | Adds a second key with the same variable name in the same project and environment. AKM accepts it without a word. From then on every export, terminal, run and import of that project and environment refuses, and the message names neither key. Restore already has the right check. |
| EU-14 | Opens an existing KeePass vault whose entries are not in a group named "API Keys". AKM says "No keys yet." |
| EU-15 | Selects **Reload vault** and it fails. The message disappears within 3 seconds, and the old list stays. When the format upgrade fails, the message is behind the dialog and also disappears; the dialog stays open and says nothing. |

### EU-02: who reads AKM's `.env` file correctly

Today's export, then the same values with single quotes wherever a value has no single quote and no line break. Versions: Node 24.19.0, dotenv 18.0.10, dotenv-expand 1000.0.0, @next/env 16.5.3, python-dotenv 1.2.2 in its normal mode, bash 5.3.

| The secret holds | Read wrong today | Read wrong with single quotes |
|---|---|---|
| A double quote, a backslash or JSON | `node --env-file`, dotenv, dotenv-expand, Next.js | nobody |
| `${NAME}` | dotenv-expand, Next.js, python-dotenv | the same three |
| `$NAME` or `$$` | dotenv-expand, Next.js | the same two |
| A double quote and `$(command)` | The four Node readers. **`source .env` in a shell runs the command** | dotenv-expand only |
| Line breaks (a private key) | `source .env` in a shell | the same |
| A single quote, spaces and `#`, Base64, a URL | nobody | nobody |

So one small change of the writer repairs the common cases. Values with `$` cannot be made safe for every reader, so AKM should name those keys when it saves. [design/unit3.md](../design/unit3.md) already says that Node readers were not compared; its python-dotenv fixtures were made with interpolation off.

## Inferred, and not run

These come from reading the source or from the documented behaviour of Windows. Each needs one look before it becomes a finding.

- **First start on a small laptop.** The window opens at 1180 x 800 with no limit to the screen. On a 1920 x 1080 screen at 150 percent, about 1280 x 672 is free, so the bottom buttons would be outside the screen.
- **Browser commands stay on.** The web view's defaults leave Refresh, Print, Find and the right-click menu active, and AKM does not change them. A refresh would drop a half-filled form. Print could put a revealed secret on paper.
- **The save window has no parent window**, so it can end up behind AKM. The folder window sets one.
- **A new vault on a FAT or exFAT drive** should fail, because the first save needs a hard link. FIRST_USE.md says that such a drive works with a warning.
- **Two AKM windows at the same time**, and a vault path that is typed without a drive: no code handles either.
- **Windows clipboard history and cloud clipboard** keep an ordinary copy when they are on. This is the effect of EU-11 and EU-12.
- **The CLI's hidden prompt** reads one line, so it should cut a pasted private key (EU-01). `--secret-stdin` keeps it whole.

## Already known, and still felt by a person

Not new, and not counted: no old secret can be seen or restored after a wrong rotation (FV-23); the master password cannot be changed in AKM (M2); two list faults (LOOK-R2-01, LOOK-R2-02); the unsigned setup program; the six owner-present tests that nobody has run.

## Tried, and found good

- The CLI refuses a wrong password, a password that is too short, and a vault that is cut in half, has one changed bit or is empty.
- A save over a file that changed on disk is refused (the project's own tests).
- `akm run` gives a program the exact value in every case of the table above. It does not pass the master password, and it returns the program's exit code. Git, Node, npm, pnpm, Python, uv, Cargo, Java, WSL, VS Code and the coding agents start.
- AKM opens a vault that KeePassXC 2.8.0 made. The project's own interchange tests cover the other direction.
- An expiry date shows the same day in India, California and New Zealand.
- 1,500 keys: a letter in the search takes 84 to 160 ms.
- An automatic accessibility check of ten screens in both themes found only label wording.
- The create screen says plainly that a lost master password cannot be recovered.
- A wrong key name in the CLI gives a list of the possible keys with their IDs.

## Not covered

The real window, the real clipboard, the native dialogs, the terminal window, Windows lock and sleep, the setup program, real high contrast, a real screen reader, Docker Compose as a reader, and a real sync client. Most of them need the owner ([FIRST_USE.md](../FIRST_USE.md)).

## Recommended order

1. **One small round for cause A, the visible part of cause B, and EU-02, 03 and 04:** EU-01 to EU-09. They lose or change something, or hide that it happened.
2. **Then the first hour of a new person:** EU-10 to EU-16.
3. **Then the P3 rows**, by cause.
4. The owner-present tests after round 1, on the new build. Before it, the owner would test screens that are about to change.
