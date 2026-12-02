import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { ScreenSkeleton } from "./screen-skeleton";
const meta = {
  title: "Shared/ScreenSkeleton",
  component: ScreenSkeleton,
  args: { label: "Context catalog", kind: "catalog" },
} satisfies Meta<typeof ScreenSkeleton>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Catalog: Story = {};
export const Detail: Story = { args: { kind: "detail", label: "Context" } };
export const Assembly: Story = {
  args: { kind: "assembly", label: "Assembly" },
};
export const Run: Story = { args: { kind: "run", label: "saved run" } };
export const Table: Story = { args: { kind: "table", label: "data product" } };
