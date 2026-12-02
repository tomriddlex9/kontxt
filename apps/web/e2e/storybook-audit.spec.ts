import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
test.use({ reducedMotion: "reduce" });
const storybook = process.env.STORYBOOK_URL;
test("every product story renders and passes WCAG checks", async ({
  page,
  request,
}) => {
  test.skip(!storybook, "Set STORYBOOK_URL to the built local Storybook.");
  test.setTimeout(240000);
  const response = await request.get(`${storybook}/index.json`);
  expect(response.ok()).toBe(true);
  const index = (await response.json()) as {
    entries: Record<string, { id: string; type: string }>;
  };
  const stories = Object.values(index.entries).filter(
    (entry) => entry.type === "story",
  );
  expect(stories.length).toBeGreaterThan(0);
  for (const story of stories)
    await test.step(story.id, async () => {
      await page.goto(
        `${storybook}/iframe.html?id=${encodeURIComponent(story.id)}&viewMode=story`,
      );
      await expect
        .poll(() =>
          page.evaluate(() =>
            Boolean(
              document.querySelector("#storybook-root")?.childElementCount ||
              document.querySelector('[role="dialog"]'),
            ),
          ),
        )
        .toBe(true);
      await expect(page.locator(".sb-errordisplay")).not.toBeVisible();
      const result = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze();
      expect(result.violations).toEqual([]);
    });
});
