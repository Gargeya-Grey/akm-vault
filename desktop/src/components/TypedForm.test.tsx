import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { adoptReservation, nativeOwner } from "../nativeSession";
import { acknowledgeCompletions, invalidateSession, retainedCompletions } from "../sessionBoundary";
import type { KeyView } from "../types";
import { KeysView } from "./KeysView";
import { RecycleBin } from "./RecycleBin";
import { UseKeys } from "./UseKeys";

// EU-01 and EU-05 to EU-08. One rule for every form with typed text: what a person typed or pasted
// stays as it is until they drop it, the request succeeds, or AKM locks. A refusal says why where
// the person looks, and its advice can be followed without leaving the form.

const vault = vi.hoisted(() => ({
  keys: [] as unknown[],
  calls: [] as { command: string; args: Record<string, unknown> }[],
  /** The answers of each command that changes the vault, in order. The last one repeats. */
  replies: {} as Record<string, (() => unknown)[]>,
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (command: string, args: Record<string, unknown>) => {
    if (command === "keys_list") return vault.keys;
    if (command === "recycled_list") return vault.keys.map((key) => ({ key, deletedAt: null }));
    if (command === "vault_dismiss_warnings") return;
    vault.calls.push({ command, args });
    const replies = vault.replies[command];
    if (!replies) throw new Error(`unexpected command ${command}`);
    return (replies.length > 1 ? replies.shift()! : replies[0])();
  }),
}));

const KEY: KeyView = {
  id: "fake-key-0001", title: "Original", username: null, issuer: null, project: "demo", environment: "dev",
  scopes: [], envVar: "FAKE_KEY", resolvedEnvVar: "FAKE_KEY", url: null, notes: null, tags: [],
  expiresAt: null, rotationDays: null, createdAt: null, updatedAt: null, rotationDueAt: null,
  secretChangedAt: null, secretChange: "unknown", historyCount: 0,
};
const status = () => ({ sessionId: nativeOwner(), path: "C:/fake/vault.kdbx", exists: true, unlocked: true, keyCount: 1, vaultName: null, needsUpgrade: false });
const CHANGED = { kind: "changedOnDisk", message: "The vault changed on disk. Your change was not saved. Reload before trying again." };
const refuse = (error: unknown) => () => { throw error; };

const flush = () => act(async () => {});
async function click(name: string, scope: HTMLElement = document.body) {
  await act(async () => { fireEvent.click(within(scope).getByRole("button", { name })); });
  await flush();
}
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const sent = (command: string) => vault.calls.filter((call) => call.command === command).map(({ args }) => args);

interface Form {
  name: string;
  view: () => React.ReactElement;
  open: () => Promise<void>;
  /** The accessible name of the dialog, of its submit button and of the field that `fill` fills last. */
  dialog: string;
  submit: string;
  field: string;
  typed: string;
  fill: () => void;
  command: string;
  saved: () => unknown;
}

const SECRET_FORMS: Form[] = [
  {
    name: "Add", view: () => <KeysView />, dialog: "Add a key", submit: "Add key", field: "Secret", typed: "fake-secret-value",
    open: () => click("Add key"),
    fill: () => { type("Title", "Fake OpenAI"); type("Secret", "fake-secret-value"); },
    command: "key_add", saved: () => ({ ...KEY, id: "fake-key-0002", title: "Fake OpenAI" }),
  },
  {
    name: "Edit", view: () => <KeysView />, dialog: "Edit key", submit: "Save changes", field: "Secret (optional)", typed: "fake-secret-value",
    open: async () => { await click("Open Original"); await click("Edit"); },
    fill: () => type("Secret (optional)", "fake-secret-value"),
    command: "key_update", saved: () => KEY,
  },
  {
    name: "Rotate", view: () => <KeysView />, dialog: "Rotate secret", submit: "Rotate secret", field: "New secret", typed: "fake-secret-value",
    open: async () => { await click("Open Original"); await click("Rotate secret"); },
    fill: () => type("New secret", "fake-secret-value"),
    command: "key_rotate", saved: () => ({ key: KEY, changedAt: "2026-11-07T08:15:33Z", previousChangedAt: null }),
  },
];
const IMPORT_FORM: Form = {
  name: "Import", view: () => <UseKeys />, dialog: "Import keys", submit: "Review import", field: "Paste the .env contents", typed: "FAKE_TOKEN=fake-value",
  open: () => click("Import .env…"),
  fill: () => { type("Target project", "demo"); type("Target environment", "dev"); type("Paste the .env contents", "FAKE_TOKEN=fake-value"); },
  command: "env_import", saved: () => ({ added: 1, updated: 0 }),
};
const FORMS = [...SECRET_FORMS, IMPORT_FORM];

const dialog = (form: Form) => screen.getByRole("dialog", { name: form.dialog });
const isOpen = (form: Form) => screen.queryByRole("dialog", { name: form.dialog }) !== null;
const value = (form: Form) => (screen.getByLabelText(form.field) as HTMLInputElement).value;
const clickOutside = (form: Form) => act(async () => { fireEvent.mouseDown(dialog(form).closest(".overlay")!); });
const escape = () => act(async () => { fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" }); });

async function start(form: Form, replies: Record<string, (() => unknown)[]> = {}) {
  Object.assign(vault, { keys: [KEY], calls: [], replies: { [form.command]: [form.saved], vault_reload: [status], ...replies } });
  await act(async () => { render(form.view()); });
  await flush();
  await form.open();
}

beforeEach(() => { invalidateSession(); adoptReservation(crypto.randomUUID()); });
afterEach(() => {
  cleanup();
  invalidateSession();
  acknowledgeCompletions(retainedCompletions().map(({ id }) => id));
});

for (const form of FORMS) {
  // EU-05: many providers show a new secret once.
  test(`${form.name}: a refused request keeps what was typed, and the same text can be sent again`, async () => {
    await start(form, { [form.command]: [refuse({ kind: "save", message: "The vault could not be saved. (fake)" }), form.saved] });
    form.fill();
    await click(form.submit, dialog(form));
    expect(within(dialog(form)).getByText("The vault could not be saved. (fake)")).toBeTruthy();
    expect(value(form)).toBe(form.typed);
    await click(form.submit, dialog(form));
    const [first, second] = sent(form.command).map(({ operationId: _, ...args }) => args);
    expect(second).toEqual(first);
    expect(isOpen(form)).toBe(false);
  });
}

// EU-07: a click beside a form with typed text does nothing, and Escape asks.
for (const form of FORMS) {
  test(`${form.name}: an untouched form closes at once on a click outside and on Escape`, async () => {
    await start(form);
    await clickOutside(form);
    expect(isOpen(form)).toBe(false);
    cleanup();
    await start(form);
    await escape();
    expect(isOpen(form)).toBe(false);
  });

  test(`${form.name}: typed text survives a click outside, and Escape asks before it goes`, async () => {
    await start(form);
    form.fill();
    screen.getByLabelText(form.field).focus();
    await clickOutside(form);
    expect(value(form)).toBe(form.typed);
    expect(screen.queryByText("Discard what you typed?")).toBeNull();

    await escape();
    const question = within(dialog(form)).getByRole("group", { name: "Discard what you typed?" });
    // The answer that keeps the text is the one that Enter, Space or a second Escape gives.
    expect(document.activeElement).toBe(within(question).getByRole("button", { name: "Keep editing" }));
    await click("Keep editing");
    expect(value(form)).toBe(form.typed);
    expect(document.activeElement).toBe(screen.getByLabelText(form.field));
    expect(screen.queryByText("Discard what you typed?")).toBeNull();

    await escape();
    await escape();
    expect(value(form)).toBe(form.typed);
    expect(screen.queryByText("Discard what you typed?")).toBeNull();

    await escape();
    await click("Discard");
    expect(isOpen(form)).toBe(false);
    expect(sent(form.command)).toEqual([]);
  });

  test(`${form.name}: Cancel and Close still close a form with typed text at once`, async () => {
    for (const name of form.name === "Rotate" ? ["Cancel"] : ["Cancel", "Close"]) {
      await start(form);
      form.fill();
      await click(name, dialog(form));
      expect(isOpen(form)).toBe(false);
      cleanup();
    }
  });
}

// EU-06: the refusal says "Reload before trying again", so the button that reloads is beside it.
const UNREADABLE = { kind: "io", message: "The vault file could not be read. (fake)" };
for (const form of FORMS) {
  test(`${form.name}: after a change on disk the form itself reloads the vault, and the same text goes again`, async () => {
    await start(form, { [form.command]: [refuse(CHANGED), form.saved], vault_reload: [refuse(UNREADABLE), status] });
    form.fill();
    await click(form.submit, dialog(form));
    expect(within(dialog(form)).getByText(CHANGED.message)).toBeTruthy();

    await click("Reload vault", dialog(form));
    expect(within(dialog(form)).getByText(UNREADABLE.message)).toBeTruthy();

    // The other device took the key out of the list. The form and its text stay all the same.
    vault.keys = [];
    within(dialog(form)).getByRole("button", { name: "Reload vault" }).focus();
    await click("Reload vault", dialog(form));
    expect(sent("vault_reload")).toHaveLength(2);
    expect(within(dialog(form)).queryByText(CHANGED.message)).toBeNull();
    expect(within(dialog(form)).queryByRole("button", { name: "Reload vault" })).toBeNull();
    expect(document.activeElement).toBe(within(dialog(form)).getByRole("button", { name: form.submit }));
    expect(value(form)).toBe(form.typed);

    await click(form.submit, dialog(form));
    const [first, second] = sent(form.command).map(({ operationId: _, ...args }) => args);
    expect(second).toEqual(first);
    expect(isOpen(form)).toBe(false);
  });

  test(`${form.name}: only a change on disk offers a reload`, async () => {
    await start(form, { [form.command]: [refuse({ kind: "save", message: "The vault could not be saved. (fake)" })] });
    form.fill();
    await click(form.submit, dialog(form));
    expect(within(dialog(form)).queryByRole("button", { name: "Reload vault" })).toBeNull();
  });
}

for (const { name, view, open, confirm, command } of [
  { name: "Move to Recycle Bin", view: <KeysView />, open: async () => { await click("Open Original"); await click("Move to Recycle Bin"); }, confirm: "Move to Recycle Bin", command: "key_remove" },
  { name: "Delete for good", view: <RecycleBin />, open: () => click("Delete Original for good"), confirm: "Delete for good", command: "key_purge" },
]) {
  test(`${name}: after a change on disk the question itself reloads the vault, and asks about the key as it is now`, async () => {
    Object.assign(vault, { keys: [KEY], calls: [], replies: { [command]: [refuse(CHANGED), () => undefined], vault_reload: [status] } });
    await act(async () => { render(view); });
    await flush();
    await open();
    await click(confirm, screen.getByRole("dialog"));
    expect(within(screen.getByRole("dialog")).getByText(CHANGED.message)).toBeTruthy();
    vault.keys = [{ ...KEY, title: "Renamed elsewhere" }];
    await click("Reload vault", screen.getByRole("dialog"));
    expect(within(screen.getByRole("dialog")).getByText("Renamed elsewhere")).toBeTruthy();
    expect(within(screen.getByRole("dialog")).queryByText(CHANGED.message)).toBeNull();
    await click(confirm, screen.getByRole("dialog"));
    expect(sent(command)).toHaveLength(2);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
}

// EU-08: a form that needs something more goes to the field that it names.
const [ADD, EDIT, ROTATE] = SECRET_FORMS;
for (const [form, fill, field, text] of [
  [ADD, () => type("Title", "Fake OpenAI"), "Secret", "Paste the secret value."],
  [EDIT, () => type("Title", " "), "Title", "Give the key a title."],
  [ROTATE, () => {}, "New secret", "Paste the new secret value."],
  [IMPORT_FORM, () => type("Target environment", "dev"), "Target project", "Choose the target project and environment. Imports never search other scopes."],
  [IMPORT_FORM, () => type("Target project", "demo"), "Target environment", "Choose the target project and environment. Imports never search other scopes."],
  [IMPORT_FORM, () => { type("Target project", "demo"); type("Target environment", "dev"); }, "Paste the .env contents", "Paste at least one NAME=value line."],
] as const) {
  test(`${form.name} without "${field}" says so and goes to that field`, async () => {
    await start(form);
    fill();
    within(dialog(form)).getByRole("button", { name: form.submit }).focus();
    await click(form.submit, dialog(form));
    expect(within(dialog(form)).getByRole("alert").textContent).toBe(text);
    expect(document.activeElement).toBe(screen.getByLabelText(field));
    expect(sent(form.command)).toEqual([]);
  });
}

// EU-01: a password field holds one line, and a browser turns the line breaks of a pasted private
// key into spaces. The key reaches native code as it was pasted, or it is no key.
const PRIVATE_KEY = "-----BEGIN FAKE KEY-----\nZmFrZS1rZXk\n-----END FAKE KEY-----\n";
const paste = (form: Form, text: string) => act(async () => { fireEvent.paste(screen.getByLabelText(form.field), { clipboardData: { getData: () => text } }); });
const secretSent = (form: Form) => { const args = sent(form.command)[0]; return form.command === "key_rotate" ? args.secret : (args.draft as { secret?: string }).secret; };

for (const form of SECRET_FORMS) {
  test(`${form.name}: a pasted secret of several lines reaches native code with its line breaks`, async () => {
    await start(form);
    if (form === ADD) type("Title", "Fake key file");
    await paste(form, "an earlier paste\nof two lines");
    // Windows puts CR LF on the clipboard. A second paste takes the place of the first.
    await paste(form, PRIVATE_KEY.replaceAll("\n", "\r\n"));
    expect(within(dialog(form)).getByText("3 lines, kept as you pasted them.")).toBeTruthy();
    await click(form.submit, dialog(form));
    expect(secretSent(form)).toBe(PRIVATE_KEY);
  });

  test(`${form.name}: several lines can only be cleared or pasted again, never half edited`, async () => {
    await start(form);
    if (form === ADD) type("Title", "Fake key file");
    await paste(form, PRIVATE_KEY);
    const field = screen.getByLabelText(form.field) as HTMLInputElement;
    expect([field.type, field.readOnly]).toEqual(["password", true]);
    await click("Clear", dialog(form));
    expect([field.value, field.readOnly, document.activeElement === field]).toEqual(["", false, true]);
    expect(within(dialog(form)).queryByText(/kept as you pasted/)).toBeNull();
    type(form.field, "fake-secret-value");
    await click(form.submit, dialog(form));
    expect(secretSent(form)).toBe("fake-secret-value");
  });

  test(`${form.name}: one line that was copied with its line break stays one line`, async () => {
    await start(form);
    if (form === ADD) type("Title", "Fake OpenAI");
    type(form.field, "fake--value");
    (screen.getByLabelText(form.field) as HTMLInputElement).setSelectionRange(5, 5);
    await paste(form, "secret\r\n");
    expect(within(dialog(form)).queryByText(/kept as you pasted/)).toBeNull();
    await click(form.submit, dialog(form));
    expect(secretSent(form)).toBe("fake-secret-value");
  });
}
