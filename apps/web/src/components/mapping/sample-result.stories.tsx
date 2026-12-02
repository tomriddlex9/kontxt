import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { MappingSampleState } from "./sample-result";
const meta = {
  title: "Mapping/SampleResult",
  component: MappingSampleState,
  args: {
    result: {
      termId: "g_tenure",
      employeeId: "E1042",
      source: "Synthetic HRIS",
      available: true,
      value: 0,
      masked: false,
      asOf: "2026-12-02T00:00:00Z",
      cached: false,
    },
  },
} satisfies Meta<typeof MappingSampleState>;
export default meta;
type Story = StoryObj<typeof meta>;
export const ResolvedZero: Story = {};
export const Masked: Story = {
  args: { result: { ...meta.args.result, value: "***", masked: true } },
};
export const Missing: Story = {
  args: {
    result: {
      ...meta.args.result,
      available: false,
      value: null,
      reason: "missing",
    },
  },
};
export const SourceUnavailable: Story = {
  args: {
    result: {
      ...meta.args.result,
      available: false,
      value: null,
      reason: "source_unavailable",
    },
  },
};
export const InvalidInput: Story = {
  args: {
    result: {
      ...meta.args.result,
      available: false,
      value: null,
      reason: "invalid_input",
    },
  },
};
export const Loading: Story = { args: { result: undefined, pending: true } };
export const Error: Story = {
  args: {
    result: undefined,
    error: new globalThis.Error(
      "Test access is missing. Request a scoped test grant from the data owner.",
    ),
  },
};
export const Cached: Story = {
  args: { result: { ...meta.args.result, cached: true } },
};
