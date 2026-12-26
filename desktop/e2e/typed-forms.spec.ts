import { expect, test, type Locator, type Page } from "@playwright/test";
import { installNativeBoundaryMock } from "./native-boundary";

// EU-08: a refused request must not look like a dead button. The message of Add key was 253 to 633 px
// below the edge of the window at these sizes, and nothing moved.
const SIZES = [{ width: 900, height: 620 }, { width: 1180, height: 800 }, { width: 1920, height: 1000 }];

const CHANGED = { kind: "changedOnDisk", message: "The vault changed on disk. Your change was not saved. Reload before trying again." };
const WRONG = { kind: "open", message: "That password does not open this vault, or the file is not a supported KDBX vault." };
const refusals = { key_add: CHANGED, key_update: CHANGED, key_rotate: CHANGED, env_import: CHANGED, vault_unlock: WRONG, vault_create: WRONG };

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const lock = (page: Page) => page.evaluate(() => (window as unknown as { __akmTest: { emitLock: () => void } }).__akmTest.emitLock());

const FORMS: { name: string; message: string; send: (page: Page) => Promise<void> }[] = [
  {
    name: "Add key", message: CHANGED.message,
    send: async (page) => {
      await button(page, "Add key").click();
      await page.getByLabel("Title").fill("Fake OpenAI");
      await page.getByLabel("Secret").fill("fake-secret-value");
      await page.getByRole("dialog").getByRole("button", { name: "Add key" }).click();
    },
  },
  {
    name: "Edit key", message: CHANGED.message,
    send: async (page) => {
      await page.locator(".key-row").first().click();
      await button(page, "Edit").click();
      await page.getByLabel("Title").fill("Fake OpenAI");
      await button(page, "Save changes").click();
    },
  },
  {
    name: "Rotate secret", message: CHANGED.message,
    send: async (page) => {
      await page.locator(".key-row").first().click();
      await button(page, "Rotate secret").click();
      await page.getByLabel("New secret").fill("fake-secret-value");
      await button(page, "Rotate secret").click();
    },
  },
  {
    name: "Import", message: CHANGED.message,
    send: async (page) => {
      await button(page, "Use keys").click();
      await button(page, "Import .env…").click();
      await page.getByLabel("Paste the .env contents").fill("FAKE_TOKEN=fake-value");
      await page.getByLabel("Target project").fill("demo");
      await page.getByLabel("Target environment").fill("dev");
      await button(page, "Review import").click();
    },
  },
  {
    name: "Unlock", message: WRONG.message,
    send: async (page) => {
      await lock(page);
      await page.getByLabel("Master password").fill("fake-master-password");
      await button(page, "Unlock vault").click();
    },
  },
  {
    name: "Create vault", message: WRONG.message,
    send: async (page) => {
      await lock(page);
      await button(page, "Create a new vault instead").click();
      await page.getByLabel("Master password").fill("fake-master-password");
      await page.getByLabel("Confirm password").fill("fake-master-password");
      await button(page, "Create vault").click();
    },
  },
];

/** The first and the last line of the element are inside the window, and nothing covers them. */
const inSight = (target: Locator) => target.evaluate((node) => {
  const box = node.getBoundingClientRect();
  return [box.top + 4, box.bottom - 4].every((y) => node.contains(document.elementFromPoint(box.left + box.width / 2, y)));
});

async function open(page: Page, options: Parameters<typeof installNativeBoundaryMock>[4] = { refusals }) {
  await installNativeBoundaryMock(page, "dark", undefined, undefined, options);
  await page.goto("/");
  await expect(button(page, "Add key")).toBeVisible();
}

for (const { name, message, send } of FORMS) {
  test(`${name}: a refusal is in sight, whatever the size of the window`, async ({ page }) => {
    await open(page);
    const found: Record<string, boolean> = {};
    for (const size of SIZES) {
      await page.setViewportSize(size);
      await page.reload();
      await send(page);
      // A refused import is also written behind the drawer, in the view.
      const notice = page.getByRole("alert").filter({ hasText: message }).last();
      await expect(notice).toBeVisible();
      found[`${size.width} x ${size.height}`] = await inSight(notice);
    }
    expect(found).toEqual({ "900 x 620": true, "1180 x 800": true, "1920 x 1000": true });
  });
}

test("Add key without a secret goes to the secret field, and says why", async ({ page }) => {
  await open(page);
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await page.reload();
    await button(page, "Add key").click();
    await page.getByLabel("Title").fill("Fake OpenAI");
    await page.getByLabel("Notes").fill("The last field, so the drawer is scrolled to its end.");
    await page.getByRole("dialog").getByRole("button", { name: "Add key" }).click();
    await expect(page.getByLabel("Secret")).toBeFocused();
    expect(await inSight(page.getByLabel("Secret"))).toBe(true);
    expect(await inSight(page.getByRole("alert"))).toBe(true);
  }
});

test("the message of a refused form never hides the field that has the focus", async ({ page }) => {
  await page.setViewportSize(SIZES[0]);
  await open(page);
  await FORMS[0].send(page);
  await expect(page.getByRole("alert")).toBeVisible();
  for (const field of await page.getByRole("dialog").locator("input, textarea").all()) {
    await field.focus();
    expect(await inSight(field), await field.getAttribute("id") ?? "").toBe(true);
  }
});

test("a declined import says so in sight", async ({ page }) => {
  await page.setViewportSize(SIZES[0]);
  await open(page, { importReply: "decline" });
  await FORMS.find(({ name }) => name === "Import")!.send(page);
  const note = page.getByRole("dialog").getByText("Nothing was imported. You declined it in the confirmation window.");
  await expect(note).toBeVisible();
  expect(await inSight(note)).toBe(true);
});

// EU-01, in a real password field. The paste is an event of the test's own, so nobody's clipboard is touched.
for (const { name, open: openForm, field, command } of [
  { name: "Add key", field: "Secret", command: "key_add", open: async (page: Page) => { await button(page, "Add key").click(); await page.getByLabel("Title").fill("Fake key file"); } },
  { name: "Rotate secret", field: "New secret", command: "key_rotate", open: async (page: Page) => { await page.locator(".key-row").first().click(); await button(page, "Rotate secret").click(); } },
]) {
  test(`${name}: a pasted key of several lines keeps its line breaks and stays masked`, async ({ page }) => {
    await page.setViewportSize(SIZES[0]);
    await open(page);
    await openForm(page);
    const secret = page.getByLabel(field);
    await secret.evaluate((node) => {
      const data = new DataTransfer();
      data.setData("text/plain", "line one\r\nline two\r\nline three\r\n");
      node.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    });
    await expect(page.getByText("3 lines, kept as you pasted them.")).toBeVisible();
    await expect(secret).toHaveAttribute("type", "password");
    expect(await page.getByRole("dialog").textContent()).not.toContain("line one");
    await page.getByRole("dialog").getByRole("button", { name, exact: true }).click();
    const sent = await page.evaluate((wanted) => (window as unknown as { __akmTest: { calls: { command: string; args: { secret?: string; draft?: { secret: string } } }[] } }).__akmTest.calls.find((call) => call.command === wanted)?.args, command);
    expect(sent?.secret ?? sent?.draft?.secret).toBe("line one\nline two\nline three\n");
  });
}

test("a question, a refusal and a reload leave the form where it is scrolled", async ({ page }) => {
  await page.setViewportSize(SIZES[0]);
  await open(page);
  await button(page, "Add key").click();
  await page.getByLabel("Title").fill("Fake OpenAI");
  await page.getByLabel("Secret").fill("fake-secret-value");
  const scrolled = () => page.locator(".drawer").evaluate((node) => node.scrollTop);
  const before = await scrolled();
  // Keys, not clicks: Playwright scrolls the form itself when it has to try a click again.
  await page.keyboard.press("Escape");
  await expect(button(page, "Keep editing")).toBeFocused();
  expect(await scrolled(), "when the form asks").toBe(before);
  await button(page, "Keep editing").press("Enter");
  await page.getByRole("dialog").getByRole("button", { name: "Add key" }).press("Enter");
  await expect(page.getByRole("alert")).toBeVisible();
  expect(await scrolled(), "after the refusal").toBe(before);
  await page.getByRole("dialog").getByRole("button", { name: "Reload vault" }).press("Enter");
  await expect(page.getByText("The vault is reloaded. You can try again now.")).toBeVisible();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Add key" })).toBeFocused();
  expect(await scrolled(), "after the reload").toBe(before);
});
