"use client";
import * as Popover from "@radix-ui/react-popover";
import { useWorkspace } from "@/lib/hooks/use-workspace";
import { Input, Select } from "@/components/ui/input";
function Chip({
  label,
  value,
  children,
}: {
  label: string;
  value: string;
  children: React.ReactNode;
}) {
  return (
    <Popover.Root>
      <Popover.Trigger className="rounded-md border border-line bg-raised px-2 py-1 text-xs">
        <span className="mr-1 text-ink-2">{label}</span>
        {value}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          sideOffset={6}
          className="z-50 w-60 rounded-lg border border-line bg-raised p-3 shadow-[var(--shadow-pop)]"
        >
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
export function Understood({
  input,
  contextId,
  onChange,
  disabled,
}: {
  input: Record<string, unknown>;
  contextId: string;
  onChange: (i: Record<string, unknown>) => void;
  disabled?: boolean;
}) {
  const { employees } = useWorkspace();
  const set = (key: string, value: unknown) =>
    onChange({ ...input, [key]: value });
  const person = employees.find((e) => e.id === input.employee_id);
  return (
    <fieldset disabled={disabled} className="flex flex-wrap items-center gap-2">
      <legend className="mb-2 text-xs text-ink-2">We understood</legend>
      <Chip label="Person" value={person?.name ?? "Not named"}>
        <Select
          aria-label="Person"
          value={String(input.employee_id ?? "")}
          onChange={(e) => set("employee_id", e.target.value)}
        >
          <option value="">Choose a person</option>
          {employees.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </Select>
      </Chip>
      <Chip label="Leave" value={`${input.days ?? 0} days`}>
        <Input
          aria-label="Leave days"
          type="number"
          min={1}
          max={60}
          value={String(input.days ?? 1)}
          onChange={(e) => set("days", Number(e.target.value))}
        />
      </Chip>
      <Chip label="From" value={String(input.start_date ?? "Not given")}>
        <Input
          aria-label="Start date"
          type="date"
          value={String(input.start_date ?? "")}
          onChange={(e) => set("start_date", e.target.value)}
        />
      </Chip>
      {contextId === "ctx_wfa" && (
        <>
          <Chip
            label="Abroad in"
            value={String(input.destination ?? "Not given")}
          >
            <Input
              aria-label="Destination"
              value={String(input.destination ?? "")}
              onChange={(e) => set("destination", e.target.value)}
            />
          </Chip>
          <Chip label="Days abroad" value={String(input.abroad_days ?? 0)}>
            <Input
              aria-label="Days abroad"
              type="number"
              min={1}
              max={60}
              value={String(input.abroad_days ?? 1)}
              onChange={(e) => set("abroad_days", Number(e.target.value))}
            />
          </Chip>
        </>
      )}
    </fieldset>
  );
}
