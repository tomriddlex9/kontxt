import { test, expect, type Page } from "@playwright/test";
test.use({
  trace: "off",
  video: "off",
  screenshot: "off",
  reducedMotion: "reduce",
});
const storybook = process.env.STORYBOOK_URL;
async function story(page: Page, id: string) {
  await page.goto(`${storybook}/iframe.html?id=${id}&viewMode=story`);
  await expect(page.locator(".sb-errordisplay")).not.toBeVisible();
}
test.describe("UI primitive keyboard and focus", () => {
  test.skip(!storybook, "Set STORYBOOK_URL to the built component workshop.");
  test("dialog traps focus, closes with Escape and restores the trigger", async ({
    page,
  }) => {
    await story(page, "ui-overlays--dialog-closed");
    const trigger = page.getByRole("button", {
      name: "Open dialog",
      exact: true,
    });
    await trigger.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Edit display name" });
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByLabel("Display name", { exact: true }),
    ).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(
      dialog.getByRole("button", { name: "Close", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(
      dialog.getByLabel("Display name", { exact: true }),
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });
  test("sheet and drawer Escape restores their triggers", async ({ page }) => {
    for (const [id, name] of [
      ["ui-overlays--sheet-right", "Open sheet"],
      ["ui-overlays--sheet-left", "Open sheet"],
      ["ui-overlays--drawer-bottom", "Open drawer"],
    ]) {
      await story(page, id);
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(
        page.getByRole("button", { name, exact: true }),
      ).toBeFocused();
    }
  });
  test("dropdown skips disabled actions and opens a submenu by keyboard", async ({
    page,
  }) => {
    await story(page, "ui-overlays--action-menu");
    const trigger = page.getByRole("button", { name: "Open actions" });
    await trigger.focus();
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("menuitem", { name: "Copy item", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("ArrowDown", { delay: 50 });
    await expect(
      page.getByRole("menuitemcheckbox", { name: "Show details" }),
    ).toBeFocused();
    await page.keyboard.press("Space");
    await expect(page.getByText(/details: true/)).toBeVisible();
    await expect(trigger).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("menuitem", { name: "Copy item", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("End");
    await expect(
      page.getByRole("menuitem", { name: "More actions" }),
    ).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(
      page.getByRole("menuitem", { name: "Archive item" }),
    ).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByText(/Action: archive/)).toBeVisible();
  });
  test("select skips disabled options and preserves selection on Escape", async ({
    page,
  }) => {
    await story(page, "ui-controls--selection");
    const select = page.getByRole("combobox", { name: "Export format" });
    await select.focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Home");
    await expect(
      page.getByRole("option", { name: "JSON", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("ArrowDown", { delay: 50 });
    await expect(
      page.getByRole("option", { name: "Plain text", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(
      page.getByText("Selected: text", { exact: true }),
    ).toBeVisible();
    await expect(select).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("listbox")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(select).toBeFocused();
    await expect(select).toContainText("Plain text");
  });
  test("tabs, radios and toggles use roving keyboard navigation", async ({
    page,
  }) => {
    await story(page, "ui-layout--tab-panels");
    await page.getByRole("tab", { name: "Overview", exact: true }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tab", { name: /Details/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(page.getByRole("tabpanel")).toContainText("Details panel");
    await page.keyboard.press("ArrowRight");
    await expect(
      page.getByRole("tab", { name: "Overview", exact: true }),
    ).toBeFocused();
    await story(page, "ui-controls--radio-selection");
    await page.getByRole("radio", { name: "Compact", exact: true }).focus();
    await page.keyboard.press("ArrowDown", { delay: 50 });
    await expect(
      page.getByRole("radio", { name: "Comfortable", exact: true }),
    ).toBeChecked();
    await page.keyboard.press("ArrowDown", { delay: 50 });
    await expect(
      page.getByRole("radio", { name: "Compact", exact: true }),
    ).toBeChecked();
    await story(page, "ui-controls--toggle-selection");
    await page.getByRole("radio", { name: "List", exact: true }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(
      page.getByRole("radio", { name: "Grid", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("Space");
    await expect(page.getByText("View: grid", { exact: true })).toBeVisible();
  });
  test("calendar moves across dates and selects with Enter", async ({
    page,
  }) => {
    await story(page, "ui-controls--calendar-selection");
    await page
      .getByRole("button", { name: /Wednesday, December 2nd, 2026/ })
      .focus();
    await page.keyboard.press("ArrowRight");
    await expect(
      page.getByRole("button", { name: /Thursday, December 3rd, 2026/ }),
    ).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(
      page.getByText("Selected day: 3", { exact: true }),
    ).toBeVisible();
  });
  test("command filtering exposes empty state and selects a keyboard result", async ({
    page,
  }) => {
    await story(page, "ui-overlays--command-search");
    const input = page.getByRole("combobox", { name: "Choose an action" });
    await input.fill("copy");
    await page.keyboard.press("ArrowDown", { delay: 50 });
    await page.keyboard.press("Enter");
    await expect(
      page.getByText("Selected action: copy", { exact: true }),
    ).toBeVisible();
    await input.fill("not a matching command");
    await expect(
      page.getByText("No matching actions.", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("option", { name: "No matching actions.", exact: true }),
    ).toHaveAttribute("aria-disabled", "true");
    await story(page, "ui-overlays--command-modal");
    await expect(
      page.getByRole("dialog", { name: "Search actions", exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Open search dialog" }),
    ).toBeFocused();
  });
  test("form validation associates the error and focuses the invalid field", async ({
    page,
  }) => {
    await story(page, "ui-controls--form-validation");
    await page.getByRole("button", { name: "Save display name" }).focus();
    await page.keyboard.press("Enter");
    const input = page.getByRole("textbox", {
      name: "Display name",
      exact: true,
    });
    await expect(input).toBeFocused();
    await expect(input).toHaveAttribute("aria-invalid", "true");
    await expect(input).toHaveAccessibleDescription(
      "Use a name people recognize. Enter a display name.",
    );
    await page.keyboard.type("Taylor");
    await page.keyboard.press("Enter");
    await expect(
      page.getByText("Saved display name: Taylor", { exact: true }),
    ).toBeVisible();
  });
  test("resizable handle changes real panel size with Arrow and Home/End keys", async ({
    page,
  }) => {
    await story(page, "ui-layout--resizing");
    const handle = page.getByRole("separator", { name: "Resize panels" });
    await handle.focus();
    const initial = Number(await handle.getAttribute("aria-valuenow"));
    await page.keyboard.press("ArrowRight");
    await expect
      .poll(async () => Number(await handle.getAttribute("aria-valuenow")))
      .toBeGreaterThan(initial);
    await page.keyboard.press("End");
    const maximum = Number(await handle.getAttribute("aria-valuenow"));
    await page.keyboard.press("Home");
    await expect
      .poll(async () => Number(await handle.getAttribute("aria-valuenow")))
      .toBeLessThan(maximum);
  });
  test("scroll area can be scrolled by keyboard", async ({ page }) => {
    await story(page, "ui-layout--scrolling");
    const viewport = page
      .getByRole("region", { name: "Available entries" })
      .locator("[data-radix-scroll-area-viewport]");
    await viewport.focus();
    await page.keyboard.press("PageDown");
    await expect
      .poll(() => viewport.evaluate((element) => element.scrollTop))
      .toBeGreaterThan(0);
  });
  test("sidebar shortcut and trigger change collapsed state", async ({
    page,
  }) => {
    await story(page, "ui-layout--sidebar-expanded");
    const sidebar = page.locator('[data-side="left"][data-state]');
    await expect(sidebar).toHaveAttribute("data-state", "expanded");
    await page.keyboard.press("ControlOrMeta+b");
    await expect(sidebar).toHaveAttribute("data-state", "collapsed");
    await page
      .getByRole("button", { name: "Toggle Sidebar", exact: true })
      .focus();
    await page.keyboard.press("Space");
    await expect(sidebar).toHaveAttribute("data-state", "expanded");
  });
  test("mobile sidebar opens a focus-managed sheet without horizontal overflow", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await story(page, "ui-layout--sidebar-expanded");
    const trigger = page.getByRole("button", {
      name: "Toggle Sidebar",
      exact: true,
    });
    await trigger.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "Main pages" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(trigger).toBeFocused();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });
  test("popover and tooltip dismiss by Escape and retain trigger focus", async ({
    page,
  }) => {
    await story(page, "ui-overlays--popover-open");
    await expect(
      page.getByRole("dialog", { name: "Quick settings" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("button", { name: "Open quick settings" }),
    ).toBeFocused();
    await story(page, "ui-overlays--tooltip-open");
    const trigger = page.getByRole("button", { name: "More information" });
    await trigger.focus();
    await expect(page.getByRole("tooltip")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("tooltip")).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });
});
