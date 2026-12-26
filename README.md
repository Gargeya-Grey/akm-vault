# AKM

AKM keeps API keys in a KeePass file on your own Windows computer. You get a desktop
app and a command-line tool. There is no account and no server.

A key has the facts a project needs: a title, the secret, a project, an environment,
an environment-variable name, an expiry and a rotation interval. You can copy one key,
save one project's keys to a `.env` file, or start one program with that project's keys
in its environment. The file stays a normal KeePass vault. KeePassXC 2.8 can open it,
so the keys do not depend on AKM.

KeePassXC, 1Password CLI and Bitwarden Secrets Manager already cover much of this.
AKM is a narrower personal workflow: one person, one computer, no team account. It is
not a replacement for an audited password manager or a team secrets service. macOS is
out of scope.

**New here?** [docs/GETTING_STARTED.md](docs/GETTING_STARTED.md) shows how to install
AKM and add a first key, with no command line. A short account of why AKM exists, and
how to use this build as it stands, is in [docs/posts/why-akm.md](docs/posts/why-akm.md).

## Status

This is a development build. It has had no professional security audit, and there is
no public download.

The latest full review scored the implementation **91.75/100** on 14 November 2026
([third full review](docs/reviews/2026-11-14-full-review-3.md)). The same rubric
scored 87.5 and 83.5 on 13 November 2026
([second](docs/reviews/2026-11-13-full-review-2.md),
[first](docs/reviews/2026-11-13-full-review.md)), 66.25 on 9 November 2026, and
40.5 on 30 October 2026 ([baseline review](docs/reviews/2026-10-30-baseline.md)).
Fixing a reported bug does not itself establish a new score or certify security.

The release gate is an independent re-review above 90, followed by real-use testing
before wider distribution. The score is past 90. The testing is not done. Six
reviewers read the code and the documents. They did not start the app. Four would
use the command line with precautions. Two would not yet keep real keys in the
desktop app. Every reviewer wrote that the points overstate the desktop app, because
several of its flows have never run on a real Windows session. Those tests are in
[docs/FIRST_USE.md](docs/FIRST_USE.md). **Real secrets wait for that testing.** See
[SECURITY.md](SECURITY.md). Day-to-day project status is in
[docs/STATE.md](docs/STATE.md).

## What you can do in this build

In the desktop app:

- Create a vault, unlock it, and search and inspect keys.
- Add a key, reveal it for 30 seconds, or copy it.
- Import a `.env` file after you review the names. The review does not show secret values.
- Save one project's keys to a `.env` file you choose in a Windows dialog. When that
  file holds other lines, AKM names what the save would delete and asks first.
- Open a command prompt with one project's keys. No file is written.
- See expiry and rotation reminders inside AKM, and an activity list for this computer.

On the command line, the same vault supports create, add, list, get, edit, rotate,
history, export, run, delete and restore. The commands are under [CLI](#cli). That
path is the one the automated tests have run on a real build.

## What this build does not do

- It does not reset a forgotten master password.
- It does not sign the installer. Windows SmartScreen warns on an unsigned setup program.
- It does not update itself.
- It does not stop malware, a keylogger, or a person at an unlocked computer.
- It does not merge two copies of the vault. If the file changes on disk, AKM refuses the stale write.
- It does not promise that a copied secret has left the clipboard. The clear is an attempt.

The rest of this page is the precise behaviour: storage, writes, the desktop app, the
command line, the activity journal, how to build, and the limits.

## Storage, and what is actually borrowed

The source of truth is a KDBX vault. AKM uses the community Rust `keepass` crate
0.17.0, pinned to the version under test. It does not implement a new vault format
or cryptographic primitives. **The format is established; that does not make this
particular integration audited.** The library labels KDBX 4.1 writing experimental.

New vaults use KDBX 4.1, AES-256, ChaCha20 for protected fields, GZip, and Argon2id
version 1.3 with 64 MiB memory, 3 iterations and parallelism 4. New passwords must
have at least 12 Unicode characters in both the CLI and desktop. Length alone is
not strength; use a long, unique passphrase. Existing vaults with shorter passwords
can still be opened.

KDBX 3.x and 4.0 files open read-only until an **explicit format upgrade** to 4.1.
Upgrade preserves the password and KDF/cipher settings and retains the original
encrypted file. It is not a password-strength upgrade. KeePassXC can write an AKM
vault back as 4.0, requiring that confirmation again. Interchange testing uses the
real KeePassXC 2.8.0; clients without 4.1 support need an upgrade.

Entries live in the top-level `API Keys` group. Entry identity is its native KDBX
UUID, not the copyable `AKM_ID` custom field. API metadata uses `AKM_ISSUER`,
`AKM_PROJECT`, `AKM_ENV`, `AKM_SCOPES`, `AKM_ENV_VAR`, `AKM_ROTATION_DAYS`, native tags
and native expiry. Other groups and unrelated custom fields are not AKM's data.

## Writes and cloud folders

The CLI's default vault is `%APPDATA%\akm\vault.kdbx`. `%APPDATA%` is the Roaming
profile, and a domain roaming profile can sync it to a server. To keep the vault on this
computer, choose another file: pass `--vault <file>` to each command, or set `AKM_VAULT`
once, for example under `%LOCALAPPDATA%`:

```powershell
[Environment]::SetEnvironmentVariable('AKM_VAULT', "$env:LOCALAPPDATA\akm-vault\vault.kdbx", 'User')
```

Open a new terminal afterwards. The same options choose a fully downloaded OneDrive,
Dropbox or Syncthing folder.

- Readers open independent snapshots. The GUI and CLI can be open together.
- A sidecar lock serializes cooperating AKM writers only during a write. Its
  file, `<vault file name>.lock`, is empty and stays beside the vault.
- A mutation is committed in memory only after the encrypted write succeeds.
- A candidate file is decrypted and compared with the intended database before
  replacing the original. This catches integration/writer failures; using the
  same library for that check is not independent cryptographic validation.
- Fingerprints are checked before writing and again just before replacement.
  A stale snapshot must be reloaded, not silently merged. While the desktop app is
  unlocked it compares the file every 3 seconds, and it shows a notice with a Reload
  button when another program changed it.
- Each save keeps the previous version beside the vault, as a dated encrypted
  backup and as a `.bak` convenience copy. A list inside the vault names the
  dated backups that AKM wrote. AKM keeps the newest five of them, and deletes an
  older one only while the file still holds the bytes that the list records. It
  never deletes a backup that the list does not name: one from an AKM version
  before the list, one that a crash left during a save, or one from before the
  vault was renamed. Those stay until you remove them. A copy of the vault
  folder carries the list, so AKM rotates the listed backups in the copy too.
- A vault file with two names (hard links) can be read, but AKM does not save
  it. Copy the vault to a new file, open the copy, and save there.
- A vault opened through a file symbolic link can be read, but AKM does not save
  it. Open the vault by its real path. A folder reached through a junction or a
  folder link works.

**This is not a distributed lock or an atomic compare-and-swap with your sync
provider.** KeePassXC and cloud clients do not honor AKM's lock. An external writer
can still race the final check. Do not actively edit the same file on two devices.
On conflict, keep both copies and reconcile in KeePassXC. In the app, use
**Reload vault** before retrying a change. No automatic merge is attempted.

If a write completes while locking overtakes its reply, AKM displays a secret-free
completed-operation receipt. **Do not repeat that change.** Unlock and reload to
inspect the saved result. A lock does not retroactively cancel a committed write.

Same-folder backups are not a separate backup strategy. Sync deletion, disk
failure or ransomware can affect them all. Maintain an independent encrypted
backup.

## Desktop

The app provides key metadata, search, masked reveal, copy, scoped environment
export and reviewed imports. A `.env` import requires a target project and
environment. Matching is by that exact scope and variable name, never by a
variable name across the whole vault. Empty values are refused. Review the names
and replacements, then confirm; the review does not display secret values.

The native backend enforces idle locking after 10 minutes and Windows session
lock/suspend handling. Status polling does not count as activity. **Lock now** is
in the navigation bar while the vault is unlocked.

Revealed values and export previews hide after 30 seconds. Windows clipboard
copies request exclusion from clipboard history, cloud clipboard and monitoring.
AKM tries to clear its copy after 30 seconds, on lock and on normal exit. It
leaves a later user copy in place. The copy may remain if the clipboard is busy,
or if AKM stops unexpectedly. Another clipboard reader or a third-party clipboard
manager can also keep a copy. Exclusion flags cannot remove secrets copied by
older AKM builds from existing Win+V history.

The window requests screen-capture protection. This is defense in depth for
supported Windows capture APIs, not protection from malware, cameras or every
screen-capture path.

## CLI

Commands below assume a freshly built `akm.exe` is on PATH. Without `AKM_PASSWORD`,
the CLI prompts for the master password. There is no password argument because
command lines are observable by other processes. For the same reason, a key's secret
never comes from an argument: `add` and `rotate` read it from a hidden prompt, or from
stdin with `--secret-stdin`.

```powershell
akm init --name "Personal API keys"
akm add "OpenAI dev" --project my-app --env dev --issuer OpenAI --env-var OPENAI_API_KEY
akm list
akm get "OpenAI dev"                # masked
akm get "OpenAI dev" --reveal       # full value; private screen only
akm get <entry-uuid> --field secret
akm edit "OpenAI dev" --env staging --clear notes   # metadata only; the secret stays

akm run --project my-app --env dev -- npm test
akm export --project my-app --env dev --output .env.local
akm upgrade --yes                   # explicit older-vault format upgrade
akm audit --verify
```

A key is selected by its entry id or its exact title, in any letter case. One rule
compares letters: each letter becomes the lowercase of its uppercase, so `Σ`, `σ` and
`ς` match, but `ß` does not match `ss`, and an accent typed as a separate mark does not
match the same accented letter typed as one character. A partial word,
or a word found in a note or URL, selects nothing: `get`, `edit`, `rm`, `rotate`, `history`,
`restore` and `purge` refuse it and list candidates by id, title, project and
environment, never a secret, note or URL. Two keys with the same title are refused
until you pass the id.

`run` and `export` require **both** project and environment, or an explicit `--all`
without filters. The GUI deliberately offers only scoped exports. No-match and
duplicate-variable cases fail rather than silently launching with the wrong
credentials. Reserved names cannot be injected: process-control names such as `PATH`,
`NODE_OPTIONS` and `AKM_*`, and settings-file names such as `KUBECONFIG` and
`GOOGLE_APPLICATION_CREDENTIALS`.

`run` removes every inherited `AKM_*` variable from the child, including
`AKM_PASSWORD`, and releases the vault before launch. Normal parent environment
variables still pass through. A child can read and exfiltrate the specific keys
you intentionally supply; project scoping is least privilege, not a sandbox.
Windows `.cmd` tools are resolved explicitly. Shell/batch argument restrictions
may reject unsafe input rather than attempting to quote arbitrary shell code.

For automation, `AKM_PASSWORD` is still available. It remains sensitive in the
parent process environment even though it is removed from the child. Prefer the
prompt. Windows Hello/DPAPI quick unlock is not implemented.

Environment files are **plaintext secrets**. Use `--output` rather than Windows
PowerShell 5.1 `>` redirection, which can produce UTF-16. Keep exports out of source
control and shared/synced folders. The desktop save destination is chosen by a
native dialog, not a path supplied by JavaScript. File restrictions do not stop
the current Windows account or an administrator from reading an export.

File exports require Windows storage with persistent ACLs. The CLI verifies its
private temporary file's permissions before writing and publishes without replacing
an existing destination. It reads the file's location from the open handle before it
writes and after it publishes: a destination folder that was moved or replaced after the
check (for example by a junction) stops the export. Write/flush/sync/publication failures trigger owned-file
cleanup. If the CLI cannot confirm that it removed its temporary file, it says "could not confirm cleanup", names the file by its current name, read from the open handle, and exits with a failure, so you can delete it yourself. If it cannot read that name, it gives the name it created, says that the file may have another name now, and does not tell you to delete a file by that name. This is not secure erasure or a crash/power-loss cleanup guarantee.
Desktop exports prepare outside the lock-state gate and check authorization before
publication. A lock cancels an export that has not been authorized for publication;
an already-authorized OS operation may finish and must report its completed outcome.

## Activity journal and privacy

The journal lives on this device, in a private folder (`%LOCALAPPDATA%\akm\journal\`).
AKM writes no journal beside the vault, so a sync provider sees only the vault and its
backups. The folder's permissions give access to your Windows account only; an
administrator can still change them. AKM checks that on every use and refuses to use a
folder that other accounts, links or non-local disks could reach. It does not repair
the folder and it does not fall back to another place.

A record holds the time, the action, the key id and a count or an operation id. It holds
no key name, project, environment, path or secret value. The Activity view looks up key
names from the unlocked vault. `akm audit` runs without the password and shows ids only.

The journal belongs to the device, not to the vault. AKM links a vault to its journal
with a device-local mapping. It never writes to the vault for that. A renamed vault
keeps its journal. A vault file that changed outside AKM, and that this device has not
seen, keeps the existing journal. AKM cannot confirm that it is the same vault, and it
warns about this. So a copy that replaces the vault file can continue the journal of the
original; AKM does not promise that copies have separate journals. A different vault at
the same path, and a second vault, start their own journals. AKM never merges journals.
When AKM cannot tell which vault it has (for example, a locked file it has not seen
before), it shows the journal read-only and says so. An older `<vault>.audit.jsonl` file is reported and left untouched. AKM does
not read, move, delete or import it.

The hash chain detects some edits but cannot prove completeness. Truncating the
end, deleting the log or rewriting the whole chain is not authenticated. Treat it
as a convenience journal, not security evidence. A damaged journal is kept as it is,
reported by kind (`truncatedTail`, `malformedJson`, `brokenLink`, `hashMismatch`) with
no claim about the cause, and gets no new records. A damaged journal stops the reveals,
copies, exports and launches of its vault. A damaged mapping file stops them for every
vault on this device. Nothing recovers by itself. In the desktop app, Activity can start
again after you approve in a native window that names the damaged file. AKM keeps a copy
of that file beside it, byte for byte, under a dated name, and then puts a new file in its
place. After a
damaged journal, the new journal starts with a record of the gap. After a damaged mapping
file, the earlier journals stay in the folder, unchanged and linked to no vault. The next
record of each vault then starts a new journal with a record of the gap, and AKM warns
that it cannot confirm the vault's lineage. The CLI has no recovery. If a record cannot be saved
before a disclosure, an export or a launch, the action does not happen. If it cannot
be saved after a committed change, AKM prints a warning that says the change is saved
and that you must not repeat it.

Tests and proof scripts set `AKM_JOURNAL_ROOT` to a temporary absolute folder, so they
never touch the real journal. The one exception is the install test of the native-proof
workflow (`tools/test_install.ps1`): it runs the installed app without `AKM_JOURNAL_ROOT` on
a disposable runner, so it writes that runner's default journal. Its guard refuses any
other computer.

## Build and verify on Windows

Requires Rust 1.90+, Node 22.12+, Visual Studio C++ Build Tools, the Windows SDK
and WebView2.

```powershell
cargo build --release -p akm-cli --locked
cd desktop
npm ci
npm run tauri -- build -- --locked
```

The CLI is `target\release\akm.exe`. The unsigned development installers go to
`target\release\bundle\nsis`. Do not distribute
them as trusted software. A checksum identifies a build; it is not a publisher
signature. The plan for signed releases is in [docs/RELEASING.md](docs/RELEASING.md).
The full test commands, the KeePassXC interchange test and the native
GUI proof are in [docs/TESTING.md](docs/TESTING.md). Actual OS lock/suspend
delivery is not verified yet. Each promise about security, privacy or data safety, with
its evidence and its limit, is in [docs/CLAIMS.md](docs/CLAIMS.md).

## Limits

- There is no password reset or recovery service.
- The decrypted vault and plaintext copies exist in process and WebView memory.
  Closing a session is not a promise to erase every allocator or JavaScript copy.
- Malware or a compromised Windows account is outside the protection offered by
  an unlocked password manager.
- Reminders reach you inside AKM only: a summary after unlock, and a status on every
  key row. A key with a rotation interval and no known secret-change time shows
  "Rotation unknown".
- No updater, publisher signing or external professional security audit exists yet
  ([docs/RELEASING.md](docs/RELEASING.md)).
- AKM's own code has no network client and no listener. `tools/check_no_network.py`
  looks for the usual entry points; it cannot prove that no connection exists. This
  no-network promise covers AKM when it runs. The setup program holds Microsoft's
  WebView2 bootstrapper. When the WebView2 runtime is missing, the bootstrapper downloads
  it from Microsoft while AKM installs. The WebView2 runtime is Microsoft software and
  is outside the promise.
- This source tree's `.gitignore` is not protection for secrets exported into a
  different repository.

## Development

AKM is licensed under the MIT licence ([LICENSE](LICENSE)). The dependencies and their
licences are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). To report a
vulnerability, follow [SECURITY.md](SECURITY.md).

Agents and contributors start with [AGENTS.md](AGENTS.md). The requirements and
contracts are in [docs/PROJECT.md](docs/PROJECT.md), open findings in
[docs/FINDINGS.md](docs/FINDINGS.md) and the remaining work in
[docs/ROADMAP.md](docs/ROADMAP.md).
