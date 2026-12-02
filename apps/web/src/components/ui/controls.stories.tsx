import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { useForm } from "react-hook-form";
import { Button } from "./button";
import { Badge } from "./badge";
import { Input } from "./input";
import { Textarea } from "./textarea";
import { Checkbox } from "./checkbox";
import { RadioGroup, RadioGroupItem } from "./radio-group";
import { Switch } from "./switch";
import { ToggleGroup, ToggleGroupItem } from "./toggle-group";
import { Calendar } from "./calendar";
import type { DateRange } from "react-day-picker";
import { Progress } from "./progress";
import { Label } from "./label";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
  SelectGroup,
  SelectLabel,
  SelectSeparator,
} from "./select";
import {
  Form,
  FormField,
  FormItem,
  FormLabel,
  FormControl,
  FormDescription,
  FormMessage,
} from "./form";
const meta = {
  title: "UI/Controls",
  parameters: { layout: "padded", a11y: { manual: true } },
  decorators: [
    (Story) => (
      <div className="max-w-xl space-y-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta;
export default meta;
type Story = StoryObj;
export const Buttons: Story = {
  render: () => (
    <div className="flex flex-wrap gap-3">
      {(
        [
          "default",
          "secondary",
          "outline",
          "ghost",
          "link",
          "destructive",
          "brand",
        ] as const
      ).map((variant) => (
        <Button key={variant} variant={variant}>
          {variant === "brand" ? "Publish" : variant}
        </Button>
      ))}
      <Button disabled>Unavailable</Button>
      <Button aria-busy="true">Saving…</Button>
    </div>
  ),
};
export const Badges: Story = {
  render: () => (
    <div className="flex flex-wrap gap-3">
      {(
        ["success", "warning", "danger", "info", "neutral", "outline"] as const
      ).map((variant) => (
        <Badge key={variant} variant={variant} data-dot>
          {variant}
        </Badge>
      ))}
    </div>
  ),
};
export const TextFields: Story = {
  render: () => (
    <div className="space-y-4">
      <div>
        <Label htmlFor="display-name">Display name</Label>
        <Input id="display-name" placeholder="Enter a name" />
      </div>
      <div>
        <Label htmlFor="message">Message</Label>
        <Textarea id="message" placeholder="Add a note" />
      </div>
      <div>
        <Label htmlFor="invalid-field">Invalid example</Label>
        <Input
          id="invalid-field"
          aria-invalid="true"
          aria-describedby="invalid-hint"
          defaultValue=""
        />
        <p id="invalid-hint" className="mt-1 text-sm text-bad">
          A name is required.
        </p>
      </div>
      <div>
        <Label htmlFor="disabled-field">Disabled example</Label>
        <Input id="disabled-field" disabled value="Unavailable" readOnly />
      </div>
    </div>
  ),
};
function SelectDemo({ disabled = false }: { disabled?: boolean }) {
  const [value, setValue] = useState("");
  return (
    <div className="space-y-3">
      <Label htmlFor="format">Export format</Label>
      <Select value={value} onValueChange={setValue} disabled={disabled}>
        <SelectTrigger id="format" className="w-60">
          <SelectValue placeholder="Choose a format" />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <SelectLabel>Available formats</SelectLabel>
            <SelectItem value="json">JSON</SelectItem>
            <SelectItem value="csv" disabled>
              CSV unavailable
            </SelectItem>
            <SelectItem value="text">Plain text</SelectItem>
          </SelectGroup>
          <SelectSeparator />
          <SelectItem value="archive">Archive</SelectItem>
        </SelectContent>
      </Select>
      <p aria-live="polite">Selected: {value || "none"}</p>
    </div>
  );
}
export const Selection: Story = { render: () => <SelectDemo /> };
export const SelectionDisabled: Story = {
  render: () => <SelectDemo disabled />,
};
function CheckboxDemo() {
  const [checked, setChecked] = useState<boolean | "indeterminate">(
    "indeterminate",
  );
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Checkbox
          id="include-notes"
          checked={checked}
          onCheckedChange={setChecked}
        />
        <Label htmlFor="include-notes">Include notes</Label>
      </div>
      <div className="flex items-center gap-2">
        <Checkbox id="disabled-check" disabled />
        <Label htmlFor="disabled-check">Unavailable option</Label>
      </div>
      <p aria-live="polite">Selection: {String(checked)}</p>
    </div>
  );
}
export const Checkboxes: Story = { render: () => <CheckboxDemo /> };
function RadioDemo() {
  const [value, setValue] = useState("compact");
  return (
    <RadioGroup
      aria-label="Display density"
      value={value}
      onValueChange={setValue}
    >
      {[
        ["compact", "Compact"],
        ["comfortable", "Comfortable"],
        ["unavailable", "Unavailable"],
      ].map(([id, label]) => (
        <div className="flex items-center gap-2" key={id}>
          <RadioGroupItem id={id} value={id} disabled={id === "unavailable"} />
          <Label htmlFor={id}>{label}</Label>
        </div>
      ))}
    </RadioGroup>
  );
}
export const RadioSelection: Story = { render: () => <RadioDemo /> };
function SwitchDemo() {
  const [checked, setChecked] = useState(false);
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Switch
          id="notifications"
          checked={checked}
          onCheckedChange={setChecked}
        />
        <Label htmlFor="notifications">Enable notifications</Label>
      </div>
      <Switch label="Unavailable setting" disabled defaultChecked />
      <p aria-live="polite">Notifications {checked ? "enabled" : "disabled"}</p>
    </div>
  );
}
export const Switches: Story = { render: () => <SwitchDemo /> };
function ToggleDemo() {
  const [value, setValue] = useState("list");
  return (
    <div className="space-y-3">
      <ToggleGroup
        type="single"
        aria-label="View mode"
        value={value}
        onValueChange={setValue}
      >
        <ToggleGroupItem value="list">List</ToggleGroupItem>
        <ToggleGroupItem value="grid">Grid</ToggleGroupItem>
        <ToggleGroupItem value="map" disabled>
          Map unavailable
        </ToggleGroupItem>
      </ToggleGroup>
      <p aria-live="polite">View: {value || "none"}</p>
    </div>
  );
}
export const ToggleSelection: Story = { render: () => <ToggleDemo /> };
function CalendarDemo() {
  const [selected, setSelected] = useState<Date | undefined>(
    new Date(2026, 11, 2),
  );
  return (
    <div>
      <Calendar
        mode="single"
        defaultMonth={new Date(2026, 11, 1)}
        today={new Date(2026, 11, 2)}
        selected={selected}
        onSelect={setSelected}
        disabled={{ dayOfWeek: [0, 6] }}
      />
      <p aria-live="polite">Selected day: {selected?.getDate() ?? "none"}</p>
    </div>
  );
}
export const CalendarSelection: Story = { render: () => <CalendarDemo /> };
function RangeDemo() {
  const [selected, setSelected] = useState<DateRange | undefined>({
    from: new Date(2026, 11, 3),
    to: new Date(2026, 11, 8),
  });
  return (
    <Calendar
      mode="range"
      numberOfMonths={2}
      defaultMonth={new Date(2026, 11, 1)}
      today={new Date(2026, 11, 2)}
      selected={selected}
      onSelect={setSelected}
      disabled={{ before: new Date(2026, 11, 1) }}
    />
  );
}
export const CalendarRange: Story = { render: () => <RangeDemo /> };

function FormDemo() {
  const form = useForm<{ name: string }>({ defaultValues: { name: "" } });
  const [saved, setSaved] = useState("");
  return (
    <Form {...form}>
      <form
        className="space-y-4"
        onSubmit={form.handleSubmit((value) => setSaved(value.name))}
      >
        <FormField
          control={form.control}
          name="name"
          rules={{
            required: "Enter a display name.",
            minLength: { value: 2, message: "Use at least two characters." },
          }}
          render={({ field }) => (
            <FormItem>
              <FormLabel>Display name</FormLabel>
              <FormControl>
                <Input {...field} />
              </FormControl>
              <FormDescription>Use a name people recognize.</FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
        <Button type="submit">Save display name</Button>
        <p aria-live="polite">
          {saved ? `Saved display name: ${saved}` : "No display name saved"}
        </p>
      </form>
    </Form>
  );
}
export const FormValidation: Story = { render: () => <FormDemo /> };
export const ProgressStates: Story = {
  render: () => (
    <div className="space-y-5">
      {[0, 40, 100, null].map((value, index) => (
        <div key={index}>
          <p className="mb-2 text-sm">
            {value === null ? "Waiting for progress" : `${value}% complete`}
          </p>
          <Progress
            aria-label={
              value === null ? "Waiting for progress" : `${value}% complete`
            }
            value={value}
          />
        </div>
      ))}
    </div>
  ),
};
