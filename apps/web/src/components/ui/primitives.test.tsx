import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { Switch } from "./switch";
import { Progress } from "./progress";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "./form";
import { Input } from "./input";
import { useForm } from "react-hook-form";
describe("accessible primitive composition", () => {
  it("composes child handlers and forwards focus refs through asChild", async () => {
    const ref = createRef<HTMLButtonElement>();
    const order: string[] = [];
    render(
      <Button
        asChild
        ref={ref}
        onClick={(event) =>
          order.push(
            event.defaultPrevented ? "parent observed cancellation" : "parent",
          )
        }
      >
        <button
          onClick={(event) => {
            event.preventDefault();
            order.push("child");
          }}
        >
          Open example
        </button>
      </Button>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Open example" }));
    expect(order).toEqual(["child", "parent observed cancellation"]);
    expect(ref.current).toBe(
      screen.getByRole("button", { name: "Open example" }),
    );
    ref.current?.focus();
    expect(ref.current).toHaveFocus();
  });
  it("supports indeterminate and disabled checkbox keyboard semantics", async () => {
    render(
      <>
        <Checkbox aria-label="Selection" defaultChecked="indeterminate" />
        <Checkbox aria-label="Unavailable selection" disabled />
      </>,
    );
    const checkbox = screen.getByRole("checkbox", { name: "Selection" });
    expect(checkbox).toHaveAttribute("aria-checked", "mixed");
    checkbox.focus();
    await userEvent.keyboard(" ");
    expect(checkbox).toHaveAttribute("aria-checked", "true");
    const disabled = screen.getByRole("checkbox", {
      name: "Unavailable selection",
    });
    await userEvent.click(disabled);
    expect(disabled).toHaveAttribute("aria-checked", "false");
  });
  it("retains uncontrolled switch behavior and native disabled semantics", async () => {
    render(
      <>
        <Switch label="Notifications" />
        <Switch label="Unavailable switch" disabled defaultChecked />
      </>,
    );
    const control = screen.getByRole("switch", { name: "Notifications" });
    control.focus();
    await userEvent.keyboard(" ");
    expect(control).toHaveAttribute("aria-checked", "true");
    await userEvent.click(
      screen.getByRole("switch", { name: "Unavailable switch" }),
    );
    expect(
      screen.getByRole("switch", { name: "Unavailable switch" }),
    ).toHaveAttribute("aria-checked", "true");
  });
  it("exposes zero/custom maximum and indeterminate progress truthfully", () => {
    const { rerender } = render(
      <Progress aria-label="Transfer" value={0} max={10} />,
    );
    const progress = screen.getByRole("progressbar", { name: "Transfer" });
    expect(progress).toHaveAttribute("aria-valuenow", "0");
    expect(progress).toHaveAttribute("aria-valuemax", "10");
    rerender(<Progress aria-label="Transfer" value={null} />);
    expect(progress).not.toHaveAttribute("aria-valuenow");
    expect(progress).toHaveAttribute("data-state", "indeterminate");
  });
  it("connects labels, descriptions, validation errors and first-error focus", async () => {
    const save = vi.fn();
    function Example() {
      const form = useForm<{ name: string }>({ defaultValues: { name: "" } });
      return (
        <Form {...form}>
          <form onSubmit={form.handleSubmit(save)}>
            <FormField
              control={form.control}
              name="name"
              rules={{ required: "Enter a name." }}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Name</FormLabel>
                  <FormControl>
                    <Input {...field} />
                  </FormControl>
                  <FormDescription>Use a recognizable name.</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <Button type="submit">Save</Button>
          </form>
        </Form>
      );
    }
    render(<Example />);
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText("Enter a name.");
    const input = screen.getByRole("textbox", { name: "Name" });
    expect(input).toHaveFocus();
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription(
      "Use a recognizable name. Enter a name.",
    );
    await userEvent.type(input, "Taylor");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(save).toHaveBeenCalledWith({ name: "Taylor" }, expect.anything());
  });
});
