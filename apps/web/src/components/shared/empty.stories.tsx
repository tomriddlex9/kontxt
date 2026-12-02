import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { Button } from "@/components/ui/button";
import { Empty } from "./empty";
const meta = {
  title: "Shared/Empty",
  component: Empty,
  args: {
    title: "No Contexts match",
    body: "Clear the search or choose another filter.",
    action: <Button>Clear filters</Button>,
  },
} satisfies Meta<typeof Empty>;
export default meta;
type Story = StoryObj<typeof meta>;
export const NoMatches: Story = {};
export const NoRuns: Story = {
  args: {
    title: "No saved runs",
    body: "Your recorded answers appear here after you ask a question.",
    action: <Button>Ask a question</Button>,
  },
};
