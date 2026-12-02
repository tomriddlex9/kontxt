import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { ClientForm } from "./client-form";
import { withWorkspace } from "@/test/story-workspace";
const meta = {
  title: "Admin/ClientForm",
  component: ClientForm,
  decorators: [withWorkspace],
  args: { pending: false, onSave: () => {}, onCancel: () => {} },
} satisfies Meta<typeof ClientForm>;
export default meta;
type Story = StoryObj<typeof meta>;
export const NewClient: Story = {};
export const ScopedAgent: Story = {
  args: {
    initial: {
      id: "client_fixture",
      name: "Fixture HR agent",
      kind: "agent",
      domains: ["HR"],
      contextIds: ["ctx_wfa"],
      employeeIds: ["E1042"],
      rateLimitPerSecond: 5,
      active: true,
      grantVersion: 1,
      createdAt: "2026-12-02T00:00:00Z",
      syncStatus: "pending",
    },
  },
};
