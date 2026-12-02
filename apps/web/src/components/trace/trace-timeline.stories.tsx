import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { TraceTimeline } from "./trace-timeline";
const meta = {
  title: "Trace/Timeline",
  component: TraceTimeline,
  args: {
    animate: false,
    steps: [
      {
        n: 1,
        label: "Resolve the approved version",
        req: 1,
        ms: 2,
        status: "ok",
        detail: "Pinned version resolved.",
      },
      {
        n: 2,
        label: "Read the required fact",
        req: 4,
        ms: 3,
        status: "warn",
        detail: "A required source record is missing.",
      },
      {
        n: 3,
        label: "Record the package",
        req: 6,
        ms: 1,
        status: "fail",
        detail: "Persistence was unavailable.",
      },
      {
        n: 4,
        label: "Optional wording",
        req: 8,
        ms: 0,
        status: "skip",
        detail: "Wording disabled; recorded outcome preserved.",
      },
    ],
  },
} satisfies Meta<typeof TraceTimeline>;
export default meta;
type Story = StoryObj<typeof meta>;
export const RecordedStatuses: Story = {};
export const Empty: Story = { args: { steps: [] } };
export const Animated: Story = { args: { animate: true } };

export const WorkerError: Story = {
  args: {
    steps: [
      {
        n: 1,
        label: "Read required source",
        req: 4,
        ms: 10,
        status: "error",
        detail: "The source was unavailable; no outcome was guessed.",
      },
    ],
  },
};
