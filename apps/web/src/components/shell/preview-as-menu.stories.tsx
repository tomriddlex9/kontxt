import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { PreviewAsMenu } from "./preview-as-menu";
import { workspaceFixture } from "@/test/workspace-fixture";
const meta = {
  title: "Shell/PreviewAsMenu",
  component: PreviewAsMenu,
  decorators: [
    (Story) => (
      <div className="w-60 bg-nav p-3 text-nav-ink">
        <Story />
      </div>
    ),
  ],
  args: {
    people: workspaceFixture.employees,
    selectedId: null,
    onSelect: () => {},
  },
} satisfies Meta<typeof PreviewAsMenu>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Available: Story = {};
export const Selected: Story = { args: { selectedId: "E1042" } };
export const NoPeople: Story = { args: { people: [] } };
