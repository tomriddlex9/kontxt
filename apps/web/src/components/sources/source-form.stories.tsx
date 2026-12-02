import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { SourceForm } from "./source-form";
import { sourceScopeExamples } from "@/test/source-v2";
const meta = {
  title: "Data/Sources/Registration",
  component: SourceForm,
  args: {
    options: sourceScopeExamples,
    currentUserId: "usr_data",
    onSave: () => {},
    onCancel: () => {},
  },
} satisfies Meta<typeof SourceForm>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const Saving: Story = { args: { pending: true } };
export const Unavailable: Story = {
  args: {
    error: new Error("Source metadata could not be registered. Please retry."),
  },
};
export const NoScope: Story = { args: { options: [] } };
export const NoOwner: Story = {
  args: { options: [{ ...sourceScopeExamples[0], owners: [] }] },
};
