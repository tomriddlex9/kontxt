"use client";
import * as Dropdown from "@radix-ui/react-dropdown-menu";
import { Check, Eye, X } from "lucide-react";
import type { Employee } from "@/lib/contracts/models";
export function PreviewAsMenu({
  people,
  selectedId,
  onSelect,
}: {
  people: Employee[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}) {
  const selected = people.find((person) => person.id === selectedId);
  return (
    <Dropdown.Root>
      <Dropdown.Trigger
        disabled={!people.length}
        className="flex h-8 w-full items-center gap-2 rounded-md border border-nav-line px-2.5 text-[13px] text-nav-ink hover:bg-nav-2 disabled:opacity-60"
      >
        <Eye className="size-3.5" />
        <span className="flex-1 truncate text-left">
          {selected
            ? `Previewing as ${selected.name.split(" ")[0]}`
            : people.length
              ? "Preview as…"
              : "No preview people"}
        </span>
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content
          side="top"
          align="start"
          sideOffset={6}
          className="z-50 w-56 rounded-lg border border-line bg-raised p-1 shadow-[var(--shadow-pop)]"
        >
          {people.map((person) => (
            <Dropdown.Item
              key={person.id}
              onSelect={() => onSelect(person.id)}
              className="flex h-8 cursor-pointer items-center justify-between rounded-md px-2 text-[13px] outline-none data-[highlighted]:bg-sunken"
            >
              {person.name}
              {person.id === selectedId && <Check className="size-3.5" />}
            </Dropdown.Item>
          ))}
          {selected && (
            <Dropdown.Item
              onSelect={() => onSelect(null)}
              className="mt-1 flex cursor-pointer items-center gap-2 rounded-md border-t border-line px-2 py-1.5 text-[13px] text-ink-2 outline-none data-[highlighted]:bg-sunken"
            >
              <X className="size-3.5" />
              Stop previewing
            </Dropdown.Item>
          )}
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
}
