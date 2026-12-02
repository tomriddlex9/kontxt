import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { DescribeStep } from "./describe";
import { KnowledgeStep } from "./knowledge";
import { DataStep } from "./data";
import { LogicStep } from "./logic";
import { TestStep } from "./test";
import { PublishStep } from "./publish";
import { withWorkspace } from "@/test/story-workspace";
import { assemblyFixture, contextFixture } from "@/test/workspace-fixture";
const meta = {
  title: "Assembly/Steps",
  component: DescribeStep,
  decorators: [withWorkspace],
  args: {
    d: contextFixture,
    assembly: assemblyFixture,
    accepted: false,
    onAccept: () => {},
    onChange: () => {},
  },
} satisfies Meta<typeof DescribeStep>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Describe: Story = {};
export const ReviewedDescription: Story = { args: { accepted: true } };
export const Knowledge: Story = {
  render: () => (
    <KnowledgeStep
      d={contextFixture}
      confirmed={[]}
      onConfirm={() => {}}
      onPins={() => {}}
      onUpgrade={() => {}}
    />
  ),
};
export const Mappings: Story = {
  render: function MappingsStory() {
    const [mappings, setMappings] = useState(assemblyFixture.mappings);
    return (
      <DataStep
        d={contextFixture}
        mappings={mappings}
        onChange={setMappings}
        accessRequested={[]}
        onRequestAccess={() => {}}
      />
    );
  },
};
export const Precedence: Story = {
  render: () => (
    <LogicStep
      d={contextFixture}
      assembly={assemblyFixture}
      onResolve={() => {}}
      chainAccepted={false}
      onChain={() => {}}
    />
  ),
};
export const Examples: Story = {
  render: () => (
    <TestStep
      d={contextFixture}
      examples={assemblyFixture.examples}
      results={null}
      running={false}
      onRun={() => {}}
      onSave={() => {}}
    />
  ),
};
export const RunningExamples: Story = {
  render: () => (
    <TestStep
      d={contextFixture}
      examples={[]}
      results={null}
      running
      onRun={() => {}}
      onSave={() => {}}
    />
  ),
};
export const PublishBlocked: Story = {
  render: () => (
    <PublishStep
      d={contextFixture}
      assembly={assemblyFixture}
      blockers={[
        {
          id: "tests",
          step: "test",
          text: "Run the authored examples before submitting",
          fix: "Run examples",
          action: "test",
        },
      ]}
      pending={false}
      onSubmit={() => {}}
      onPublish={() => {}}
      onSave={() => {}}
    />
  ),
};
