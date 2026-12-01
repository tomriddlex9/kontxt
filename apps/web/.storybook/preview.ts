import type { Preview } from "@storybook/nextjs-vite";
import "../src/app/globals.css";
const preview: Preview = {
  parameters: {
    a11y: { test: "error" },
    nextjs: { appDirectory: true },
    controls: { expanded: true },
  },
};
export default preview;
