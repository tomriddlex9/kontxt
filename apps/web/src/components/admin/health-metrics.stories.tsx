import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { HealthMetrics } from "@/lib/contracts/models";
import { HealthMetricsView } from "./health-metrics";
const empty: HealthMetrics = {
  windowStart: "2026-12-01T00:00:00Z",
  windowEnd: "2026-12-02T00:00:00Z",
  sampleLimit: 500,
  truncated: false,
  liveRuns: 0,
  testRuns: 0,
  p50Ms: null,
  p95Ms: null,
  cantDecideRate: 0,
  runsByDay: [],
  stepLatency: [],
  outcomes: [],
  missingReasons: [],
  freshness: [],
  agents: {
    runs: 0,
    failed: 0,
    proposed: 0,
    accepted: 0,
    rejected: 0,
    acceptanceRate: null,
  },
  egress: { applied: 0, quarantined: 0, lastReceivedAt: null },
};
const meta = {
  title: "Admin/HealthMetrics",
  component: HealthMetricsView,
  args: { metrics: empty },
} satisfies Meta<typeof HealthMetricsView>;
export default meta;
type Story = StoryObj<typeof meta>;
export const NoSamples: Story = {};
export const RecordedSamples: Story = {
  args: {
    metrics: {
      ...empty,
      liveRuns: 8,
      testRuns: 11,
      p50Ms: 12.3,
      p95Ms: 28.9,
      cantDecideRate: 25,
      stepLatency: [
        {
          n: 1,
          label: "Resolve version",
          requirement: 1,
          samples: 8,
          p50Ms: 1.2,
          p95Ms: 3.4,
          errorCount: 0,
          warningCount: 0,
        },
        {
          n: 5,
          label: "Read approved facts",
          requirement: 4,
          samples: 8,
          p50Ms: 8,
          p95Ms: 20,
          errorCount: 0,
          warningCount: 2,
        },
      ],
      missingReasons: [{ fact: "Laptop record", owner: "ISG", count: 2 }],
      freshness: [
        {
          source: "Synthetic HRIS",
          samples: 8,
          cachedCount: 0,
          oldestAsOf: "2026-12-02T00:00:00Z",
          newestAsOf: "2026-12-02T00:00:00Z",
          maxAgeSeconds: 30,
        },
      ],
    },
  },
};
