import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { VersionRail } from "./version-rail";
const meta = {
  title: "Context/VersionRail",
  component: VersionRail,
  args: {
    current: "1.1.0",
    versions: [
      { version: "1.1.0", state: "draft" },
      { version: "1.0.0", state: "live" },
      { version: "0.9.0", state: "retired" },
    ],
  },
} satisfies Meta<typeof VersionRail>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Versions: Story = {};
export const Unavailable: Story = { args: { versions: undefined } };
