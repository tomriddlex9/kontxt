import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { InboxRow } from "./inbox-row";
const meta = {
  title: "Inbox/Row",
  component: InboxRow,
  decorators: [
    (Story) => (
      <ul className="rounded border border-line bg-raised">
        <Story />
      </ul>
    ),
  ],
  args: {
    item: {
      id: "inbox_fixture",
      group: "needs",
      kind: "cant_decide",
      title: "A required laptop record is missing",
      reason: "The data owner must review the missing source fact.",
      action: "Open run",
      href: "/runs",
      at: "2026-12-02T00:00:00Z",
    },
    onDone: () => {},
    onResolve: () => {},
  },
} satisfies Meta<typeof InboxRow>;
export default meta;
type Story = StoryObj<typeof meta>;
export const NeedsYou: Story = {};
export const Waiting: Story = {
  args: { item: { ...meta.args.item, group: "waiting" } },
};
export const Done: Story = {
  args: { item: { ...meta.args.item, group: "done" } },
};
export const Feedback: Story = {
  args: {
    item: {
      ...meta.args.item,
      kind: "feedback",
      title: "Review a reported answer",
    },
  },
};
export const Saving: Story = { args: { pending: true } };
