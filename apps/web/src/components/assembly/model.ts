export const STEPS = [
  { id: "describe", label: "Describe", hint: "What question it answers" },
  { id: "knowledge", label: "Knowledge", hint: "Policies and rules" },
  { id: "data", label: "Data", hint: "Where facts come from" },
  { id: "logic", label: "Logic", hint: "Order and conflicts" },
  { id: "test", label: "Test", hint: "Prove with examples" },
  { id: "publish", label: "Publish", hint: "Approvals and go-live" },
] as const;
export type StepId = (typeof STEPS)[number]["id"];
export type { Mapping, Blocker } from "@/lib/contracts/models";
