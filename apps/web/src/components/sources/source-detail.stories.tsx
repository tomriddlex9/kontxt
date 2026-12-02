import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { SourceDetail } from "./source-detail";
import { sourceExample, sourceScopeExamples } from "@/test/source-v2";
const meta = {
  title: "Data/Sources/Detail",
  component: SourceDetail,
  args: {
    source: sourceExample,
    scope: sourceScopeExamples[0],
    canDisable: true,
    onDisable: () => {},
    onRetry: () => {},
  },
} satisfies Meta<typeof SourceDetail>;
export default meta;
type Story = StoryObj<typeof meta>;
export const NotConfigured: Story = {};
export const Loading: Story = { args: { source: undefined, loading: true } };
export const Empty: Story = { args: { source: undefined } };
export const Unavailable: Story = {
  args: { error: new Error("Source details are unavailable. Retry.") },
};
export const NotVerified: Story = {
  args: { source: { ...sourceExample, status: "unverified" } },
};
export const Ready: Story = {
  args: {
    source: {
      ...sourceExample,
      status: "ready",
      credentialReferenceConfigured: true,
      capabilities: {
        ...sourceExample.capabilities,
        discovery: true,
        liveRead: true,
      },
      verification: {
        local: {
          status: "passed",
          checkedAt: sourceExample.createdAt,
          evidenceId: "evidence_local",
        },
        live: {
          status: "passed",
          checkedAt: sourceExample.createdAt,
          evidenceId: "evidence_live",
        },
      },
    },
  },
};
export const Disabled: Story = {
  args: { source: { ...sourceExample, status: "disabled" } },
};
export const NeedsAttention: Story = {
  args: {
    source: {
      ...sourceExample,
      status: "error",
      verification: {
        local: { status: "not_run" },
        live: {
          status: "failed",
          checkedAt: sourceExample.createdAt,
          evidenceId: "evidence_failed",
          errorCode: "provider_unavailable",
        },
      },
    },
  },
};
export const LocalOnly: Story = {
  args: {
    source: {
      ...sourceExample,
      verification: {
        local: {
          status: "passed",
          checkedAt: sourceExample.createdAt,
          evidenceId: "evidence_local",
        },
        live: { status: "not_run" },
      },
    },
  },
};
export const ReadOnly: Story = { args: { canDisable: false } };
export const Disabling: Story = { args: { disabling: true } };
