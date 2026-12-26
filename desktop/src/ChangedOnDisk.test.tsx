import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "./App";
import { api } from "./api";
import { beginNativeOpen, endNativeOpen } from "./nativeSession";

// EU-04: another program changed the vault file while AKM was open. AKM kept showing and copying
// the old secret, and said nothing.

const native = vi.hoisted(() => ({
  owner: "",
  onLock: undefined as undefined | ((event: { payload: { sessionId: string } }) => void),
  status: vi.fn(),
  changed: vi.fn(),
  reload: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: async (command: string, args: unknown) => {
  if (command === "vault_status") return native.status();
  if (command === "vault_file_changed") return native.changed(args);
  if (command === "vault_reload") return native.reload();
  if (command === "vault_warnings") return { application: [], operations: [] };
  if (command === "vault_lock") return undefined;
  throw new Error(command);
} }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (event: string, callback: typeof native.onLock) => {
    if (event === "vault-locked") native.onLock = callback;
    return () => {};
  }),
}));
vi.mock("./theme", () => ({ useTheme: () => ({ theme: "light", toggle: vi.fn() }) }));
vi.mock("./components/KeysView", () => ({ KeysView: () => <p>Keys region</p> }));
vi.mock("./components/Unlock", () => ({ Unlock: () => <p>Unlock screen</p> }));

const NOTICE = /The vault file changed on disk/;
const open = () => ({ sessionId: native.owner, path: "C:/fake/vault.kdbx", exists: true, remembered: true, unlocked: true, keyCount: 1, vaultName: "Fake", needsUpgrade: false });
const poll = () => act(() => vi.advanceTimersByTimeAsync(3000));

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  native.owner = crypto.randomUUID();
  endNativeOpen(beginNativeOpen());
  native.status.mockImplementation(async () => open());
  native.reload.mockImplementation(async () => open());
  native.changed.mockResolvedValue(false);
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

const start = async () => { await act(async () => { render(<App />); }); expect(screen.getByText("Keys region")).toBeTruthy(); };

test("a change by another program shows a lasting notice, and Reload clears it", async () => {
  await start();
  expect(screen.queryByText(NOTICE)).toBeNull();
  native.changed.mockResolvedValue(true);
  await poll();
  expect(native.changed).toHaveBeenLastCalledWith({ sessionId: native.owner });
  await poll();
  expect(screen.getByText(NOTICE)).toBeTruthy();
  native.changed.mockResolvedValue(false);
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Reload now" })); });
  expect(native.reload).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(NOTICE)).toBeNull();
});

test("the notice stays when the reload fails, and a reload from a form clears it too", async () => {
  native.changed.mockResolvedValue(true);
  await start();
  native.reload.mockRejectedValueOnce({ kind: "open", message: "fake refusal" });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Reload now" })); });
  expect(screen.getByText("fake refusal")).toBeTruthy();
  expect(screen.getByText(NOTICE)).toBeTruthy();
  native.changed.mockResolvedValue(false);
  await act(async () => { await api.reload(); });
  await poll();
  expect(screen.queryByText(NOTICE)).toBeNull();
});

test("an answer that a reload or a lock overtook shows nothing", async () => {
  let answer!: (changed: boolean) => void;
  native.changed.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
  await start();
  await act(async () => { await api.reload(); });
  await act(async () => { answer(true); });
  expect(screen.queryByText(NOTICE)).toBeNull();
  await poll();
  await act(async () => { answer(true); });
  expect(screen.getByText(NOTICE)).toBeTruthy();
  act(() => native.onLock?.({ payload: { sessionId: native.owner } }));
  expect(screen.queryByText(NOTICE)).toBeNull();
});

test("a slow drive gets one question at a time, and a failed question changes nothing on the screen", async () => {
  native.changed.mockResolvedValueOnce(true).mockImplementation(() => new Promise(() => {}));
  await start();
  expect(screen.getByText(NOTICE)).toBeTruthy();
  for (let count = 0; count < 5; count += 1) await poll();
  expect(native.changed).toHaveBeenCalledTimes(2);
  expect(screen.getByText("Keys region")).toBeTruthy();
  cleanup();
  native.changed.mockReset().mockResolvedValueOnce(true).mockRejectedValue({ kind: "stalePreview", message: "fake stale" });
  await start();
  await poll();
  expect(screen.getByText(NOTICE)).toBeTruthy();
  expect(screen.queryByText("fake stale")).toBeNull();
});
