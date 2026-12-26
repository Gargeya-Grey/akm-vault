# AKM design: a quiet instrument

The owner chose this direction on 2026-11-08 and gave the design of their product Odicto as the model. The three fonts stay: Instrument Sans for the interface, IBM Plex Mono for data, Literata for notes. This file is the app's own design system. It wins over the house style on the points below.

## Who it is for

Someone who has API keys in five places and no reason to care about a key manager. The app must be calm enough to leave open all day, and honest about the state of each key.

## The idea

A quiet instrument on a dark desk. Soft light and glass for the surfaces. Hairlines and exact marks for the data.

- **Depth comes from light.** A panel is glass with a light top rim and a deep soft shadow, not a border. A field is a sunken well.
- **One accent means "this one".** The accent marks the current section, a chosen item and a healthy state. It is rarely a fill. The one filled surface in a view is the primary button.
- **The glowing stem means "you are here".** It is a 2 px bar with a soft halo. It marks the current section in the rail (one element that slides from item to item), and it stands before each group and section label.
- **A key is a fine line.** `KeyCut` draws a 28 px line key. Its teeth come from the entry's ID, never from its secret. It stays quiet: it does not carry status colour. Status has its own column.
- **The lock is twelve fine pins.** A new password needs 12 characters. Each character sets one pin on the line. At 12, the line lights.
- **A key wears out.** `LifeRule` shows how much of a key's rotation interval is used, as a row of ticks.
- **A list is ours too.** `FilterSelect` keeps the real select as the field, so its name, value and automation stay the same. A real press or a key opens AKM's own list. Focus stays on the field. A screen reader or UI Automation gets the system's list, which those tools can drive. The highlight is an option's value and not its position, because the options can change while the list is open. Only opening the list and a keyboard move scroll it.
- **A row shows each fact in full.** A long project, environment or variable name wraps onto more lines, and is never clipped. Two rows that differ only at the end of a name must look different. A row's screen-reader description names its project, environment and variable. A read that failed never says that a list is empty.

## Tokens

Colour comes from a hue `--h` (165) and a chroma factor `--k` (1), at fixed lightness. The dark values are the Odicto values. The light values keep the same relationships. `--warn`, `--danger`, `--moon` and `--logo-stem` do not follow the hue, because they carry meaning.

Measured contrast, worst case over canvas, rail, glass, float and well:

| Text | Light | Dark |
|---|---|---|
| `--text` | 13.75 | 13.08 |
| `--muted` | 6.67 | 7.95 |
| `--faint` | 4.94 | 4.76 |
| `--accent` | 6.70 | 10.70 |
| `--warn` | 5.21 | 9.31 |
| `--danger` | 4.94 | 7.65 |
| `--moon` | 4.60 | 10.08 |
| `--on-action` on `--action-hi` | 6.26 | 4.84 |

## Status

Status is a shape as well as a colour, and words always go with it. A filled dot means fine. A hollow ring means look at this.

## Departures from Odicto

- AKM has light and dark. The theme switch keeps its words and its accessible name.
- A project name keeps its own letter case, because it is the user's data. Only fixed labels are capitals.
- Hover and colour changes are instant, and only `transform` animates (next section). Odicto eases colour over 120 ms.
- A dialog or drawer has no fade.
- At 1040 px and below, the rail is 92 px wide with the icon above the word. The words stay.

## Rules that tests hold

- Colour changes are instant. Only `transform` animates. Press scale is `0.97`, and reduced motion removes it.
- A dialog or drawer is fully opaque from its first frame. It slides; it never fades.
- One filled button per view.
- What a person typed or pasted stays until they drop it, the request succeeds, or AKM locks. This holds for Add, Edit, Rotate and Import. The text of an import is not masked, so it also goes when the window hides. A click outside closes only an untouched form. Escape asks "Discard what you typed?" in the row of the buttons, with Keep editing as the answer in focus. Cancel and Close need no question.
- What a request answered stands in the row of the dialog's buttons, in sight at every window size. A form that needs something more goes to that field. When the vault changed on disk, a Reload vault button stands beside the message and keeps the form.
- When another program changed the vault file, a notice with Reload now stands above every view until a reload. The keys on the screen stay as they are: only the person's click changes them.
- A secret field shows dots, never text. A pasted secret of several lines keeps its line breaks, says how many lines it holds, and takes no typing until it is cleared or pasted again.
- A dialog covers every control outside it, and its surface is opaque.
- At 150 and 200 percent text, at 900 and 1180 px, every action of a dialog or drawer can be scrolled into view, uncovered and inside the window. A row of actions wraps, a drawer keeps a scrolled control above its sticky footer, focus on a button of that footer never moves the form, and nothing scrolls sideways.
- Outside the dialogs, at 150 and 200 percent text, at 900 x 620 and 900 x 800 px, on the lock screen in its three modes (unlock, create, vault not found) and in each of the five views: every control takes a click at its centre when it is scrolled to the top or to the bottom of its view, no text is cut sideways, and nothing scrolls sideways. The page itself never scrolls; its views do. The test sets the root font of the page, not the Windows text setting, and it does not look for text that is cut at the top or the bottom of a box.
- In forced colours, each control, panel, mark and state keeps a boundary or a system colour. The block at the end of `styles.css` holds them.
- A long user name wraps, and the action beside it stays in view. Many projects scroll inside the strip.
- The current-section marker stays on its item at both rail widths.
- Accessible names are a contract with `tools/verify_windows_app.ps1` and the test suites. Change one only with its test.

## Screens

| Screen | Layout | Notes |
|---|---|---|
| Lock | Stage and form | First run, unlock and a known vault that is not there share it |
| Keys | Project strip above glass groups | Grouped by project |
| Key | Drawer | One secret on screen at a time |
| Add or edit | Drawer | Four labelled groups |
| Use keys | Two columns | Take keys out; bring keys in |
| Recycle Bin, Activity, Settings | One column | |
