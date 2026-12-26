import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "./App";

// EU-09: a known vault file that is not there (a drive that is not connected, a folder that is not
// synced yet) must not look like a first start, where a person makes a second, empty vault.

const native = vi.hoisted(() => ({ owner: "", status: vi.fn(), unlock: vi.fn(), create: vi.fn(), open: vi.fn(), save: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: (command: string, args: unknown) => {
  if (command === "vault_status") return native.status();
  if (command === "vault_prepare_open") return native.owner;
  if (command === "vault_unlock") return native.unlock(args);
  if (command === "vault_create") return native.create(args);
  if (command === "vault_warnings") return { application: [], operations: [] };
  throw new Error(command);
} }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: native.open, save: native.save }));
vi.mock("./theme", () => ({ useTheme: () => ({ theme: "light", toggle: vi.fn() }) }));

const KNOWN = "D:\\fake-synced\\vault.kdbx";
const status = (exists: boolean, remembered = true) => ({ sessionId: null, path: KNOWN, exists, remembered, unlocked: false, keyCount: 0, vaultName: null, needsUpgrade: false });
const MISSING = { name: "AKM cannot find your vault." };
const press = async (name: string) => { await act(async () => { fireEvent.click(screen.getByRole("button", { name })); }); };

beforeEach(() => { vi.resetAllMocks(); native.owner = crypto.randomUUID(); });
afterEach(cleanup);

test("a known vault that is not there says so, shows its path and does not offer a new vault first", async () => {
  native.status.mockResolvedValue(status(false));
  render(<App />);
  await screen.findByRole("heading", MISSING);
  expect(screen.getByText(KNOWN)).toBeTruthy();
  expect(screen.queryByText(/Start a vault/)).toBeNull();
  expect(screen.queryByRole("button", { name: "Create vault" })).toBeNull();
  expect(screen.queryByLabelText("Master password")).toBeNull();
  const buttons = [...document.querySelectorAll(".unlock-pane button")].map((node) => node.textContent);
  expect(buttons).toEqual(["Try again", "Browse…", "Create a new vault instead"]);
});

test("the first start still shows Start a vault", async () => {
  native.status.mockResolvedValue(status(false, false));
  render(<App />);
  await screen.findByRole("heading", { name: /Start a vault/ });
  expect(screen.queryByRole("heading", MISSING)).toBeNull();
});

test("Try again says that the file is still not there, and shows the unlock form when it is back", async () => {
  native.status.mockResolvedValue(status(false));
  render(<App />);
  await screen.findByRole("heading", MISSING);
  await press("Try again");
  expect(screen.getByText("AKM looked again. The file is still not there.")).toBeTruthy();
  native.status.mockResolvedValue(status(true));
  await press("Try again");
  expect(screen.getByRole("button", { name: "Unlock vault" })).toBeTruthy();
  expect((screen.getByLabelText("Vault file") as HTMLInputElement).value).toBe(KNOWN);
});

test("Browse opens the vault at its new place, exactly as it was picked", async () => {
  native.status.mockResolvedValue(status(false));
  render(<App />);
  await screen.findByRole("heading", MISSING);
  native.open.mockResolvedValueOnce(null);
  await press("Browse…");
  expect(screen.getByRole("heading", MISSING)).toBeTruthy();
  native.open.mockResolvedValueOnce("E:\\fake-moved\\vault.kdbx");
  await press("Browse…");
  expect(native.save).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Master password"), { target: { value: "fake-password-0123" } });
  native.unlock.mockRejectedValueOnce({ kind: "open", message: "fake refusal" });
  await press("Unlock vault");
  expect(native.unlock.mock.calls[0][0]).toMatchObject({ path: "E:\\fake-moved\\vault.kdbx" });
});

test("a new vault from there needs a place of its own, never the place of the missing one", async () => {
  native.status.mockResolvedValue(status(false));
  render(<App />);
  await screen.findByRole("heading", MISSING);
  await press("Create a new vault instead");
  expect((screen.getByLabelText("Vault file") as HTMLInputElement).value).toBe("");
  for (const label of ["Master password", "Confirm password"]) fireEvent.change(screen.getByLabelText(label), { target: { value: "fake-password-0123" } });
  await press("Create vault");
  expect(screen.getByText("Choose where the vault file should live.")).toBeTruthy();
  expect(native.create).not.toHaveBeenCalled();
  await press("I already have a vault");
  expect(screen.getByRole("heading", MISSING)).toBeTruthy();
});
