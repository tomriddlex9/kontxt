import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { OneTimeSecret } from "./one-time-secret";
const meta = {
  title: "Admin/OneTimeSecret",
  component: OneTimeSecret,
  args: {
    grant: {
      client: {
        id: "client_fixture",
        name: "Fixture app",
        kind: "app",
        domains: ["HR"],
        contextIds: ["ctx_wfa"],
        employeeIds: ["E1042"],
        rateLimitPerSecond: 20,
        active: true,
        grantVersion: 1,
        createdAt: "2026-12-02T00:00:00Z",
        syncStatus: "synced",
      },
      clientSecret: "fixture-not-a-real-secret",
    },
    onClose: () => {},
  },
} satisfies Meta<typeof OneTimeSecret>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Masked: Story = {};
