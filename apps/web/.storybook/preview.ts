import type { Preview } from "@storybook/nextjs-vite";
import "../src/app/globals.css";
const preview: Preview = {
  initialGlobals: {
    // Playwright owns automated axe runs; keep the addon available for manual review.
    a11y: { manual: true },
  },
  parameters: {
    a11y: { test: "error" },
    nextjs: { appDirectory: true },
    controls: { expanded: true },
  },
};
export default preview;
