import { useState, useRef } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { Button } from "./button";
import { Input } from "./input";
import { Label } from "./label";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from "./dialog";
import {
  Sheet,
  SheetTrigger,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "./sheet";
import {
  Drawer,
  DrawerTrigger,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerDescription,
  DrawerFooter,
  DrawerClose,
} from "./drawer";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuCheckboxItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
} from "./dropdown-menu";
import { Popover, PopoverTrigger, PopoverContent } from "./popover";
import { HoverCard, HoverCardTrigger, HoverCardContent } from "./hover-card";
import {
  Tooltip,
  TooltipProvider,
  TooltipTrigger,
  TooltipContent,
} from "./tooltip";
import {
  Command,
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandSeparator,
  CommandShortcut,
} from "./command";
import { Toaster } from "./sonner";
import { toast } from "sonner";
const meta = {
  title: "UI/Overlays",
  parameters: { layout: "padded", a11y: { manual: true } },
  decorators: [
    (Story) => (
      <TooltipProvider delayDuration={0}>
        <div className="max-w-xl">
          <Story />
        </div>
      </TooltipProvider>
    ),
  ],
} satisfies Meta;
export default meta;
type Story = StoryObj;
function DialogDemo({ open = false }: { open?: boolean }) {
  return (
    <Dialog defaultOpen={open}>
      <DialogTrigger asChild>
        <Button>Open dialog</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit display name</DialogTitle>
          <DialogDescription>
            Update the name shown in this demonstration.
          </DialogDescription>
        </DialogHeader>
        <Label htmlFor="dialog-name">Display name</Label>
        <Input id="dialog-name" defaultValue="Taylor" />
        <DialogFooter>
          <DialogClose asChild>
            <Button>Cancel changes</Button>
          </DialogClose>
          <DialogClose asChild>
            <Button variant="default">Save name</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
export const DialogClosed: Story = { render: () => <DialogDemo /> };
export const DialogOpen: Story = { render: () => <DialogDemo open /> };
function SheetDemo({ side = "right" }: { side?: "right" | "left" }) {
  return (
    <Sheet defaultOpen>
      <SheetTrigger asChild>
        <Button>Open sheet</Button>
      </SheetTrigger>
      <SheetContent side={side}>
        <SheetHeader>
          <SheetTitle>Display options</SheetTitle>
          <SheetDescription>Review options in a side panel.</SheetDescription>
        </SheetHeader>
        <p className="mt-4 text-sm">No options have been changed.</p>
      </SheetContent>
    </Sheet>
  );
}
export const SheetRight: Story = { render: () => <SheetDemo /> };
export const SheetLeft: Story = { render: () => <SheetDemo side="left" /> };
export const DrawerBottom: Story = {
  render: () => (
    <Drawer defaultOpen>
      <DrawerTrigger asChild>
        <Button>Open drawer</Button>
      </DrawerTrigger>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>Choose a display mode</DrawerTitle>
          <DrawerDescription>
            This panel supports touch and keyboard dismissal.
          </DrawerDescription>
        </DrawerHeader>
        <DrawerFooter>
          <DrawerClose asChild>
            <Button>Keep current mode</Button>
          </DrawerClose>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  ),
};
function MenuDemo() {
  const [checked, setChecked] = useState(false);
  const [mode, setMode] = useState("compact");
  const [action, setAction] = useState("none");
  return (
    <div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button>Open actions</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuLabel>Display options</DropdownMenuLabel>
          <DropdownMenuItem onSelect={() => setAction("copy")}>
            Copy item
          </DropdownMenuItem>
          <DropdownMenuItem disabled>Unavailable action</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuCheckboxItem
            checked={checked}
            onCheckedChange={setChecked}
          >
            Show details
          </DropdownMenuCheckboxItem>
          <DropdownMenuRadioGroup value={mode} onValueChange={setMode}>
            <DropdownMenuRadioItem value="compact">
              Compact
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="comfortable">
              Comfortable
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>More actions</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuItem onSelect={() => setAction("archive")}>
                Archive item
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuContent>
      </DropdownMenu>
      <p aria-live="polite" className="mt-3">
        Action: {action}; details: {String(checked)}; density: {mode}
      </p>
    </div>
  );
}
export const ActionMenu: Story = { render: () => <MenuDemo /> };
export const PopoverOpen: Story = {
  render: () => (
    <Popover defaultOpen>
      <PopoverTrigger asChild>
        <Button>Open quick settings</Button>
      </PopoverTrigger>
      <PopoverContent aria-label="Quick settings">
        <Label htmlFor="popover-name">Display label</Label>
        <Input id="popover-name" defaultValue="Overview" />
      </PopoverContent>
    </Popover>
  ),
};
export const HoverCardOpen: Story = {
  render: () => (
    <HoverCard defaultOpen>
      <HoverCardTrigger asChild>
        <a href="#profile" className="underline">
          View author details
        </a>
      </HoverCardTrigger>
      <HoverCardContent>
        <p className="font-medium">Taylor</p>
        <p className="text-sm text-ink-2">Example author profile.</p>
      </HoverCardContent>
    </HoverCard>
  ),
};
export const TooltipOpen: Story = {
  render: () => (
    <Tooltip defaultOpen>
      <TooltipTrigger asChild>
        <Button aria-label="More information">Info</Button>
      </TooltipTrigger>
      <TooltipContent>Learn about display options</TooltipContent>
    </Tooltip>
  ),
};
function CommandDemo() {
  const [selected, setSelected] = useState("none");
  return (
    <div>
      <Command
        label="Choose an action"
        className="rounded-lg border border-line"
      >
        <CommandInput
          placeholder="Search actions"
          aria-label="Search actions"
        />
        <CommandList>
          <CommandEmpty>No matching actions.</CommandEmpty>
          <CommandGroup heading="Actions">
            <CommandItem onSelect={() => setSelected("open")}>
              Open item<CommandShortcut>↵</CommandShortcut>
            </CommandItem>
            <CommandItem disabled>Unavailable action</CommandItem>
            <CommandItem onSelect={() => setSelected("copy")}>
              Copy item
            </CommandItem>
          </CommandGroup>
          <CommandSeparator />
          <CommandGroup heading="Preferences">
            <CommandItem onSelect={() => setSelected("settings")}>
              Open settings
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </Command>
      <p aria-live="polite" className="mt-3">
        Selected action: {selected}
      </p>
    </div>
  );
}
export const CommandSearch: Story = { render: () => <CommandDemo /> };
export const CommandNoResults: Story = {
  render: () => (
    <Command label="Empty actions">
      <CommandInput placeholder="Search actions" aria-label="Search actions" />
      <CommandList>
        <CommandEmpty>No matching actions.</CommandEmpty>
      </CommandList>
    </Command>
  ),
};
function CommandModalDemo() {
  const [open, setOpen] = useState(true);
  const trigger = useRef<HTMLButtonElement>(null);
  const changeOpen = (next: boolean) => {
    setOpen(next);
    if (!next) requestAnimationFrame(() => trigger.current?.focus());
  };
  return (
    <>
      <Button ref={trigger} onClick={() => changeOpen(true)}>
        Open search dialog
      </Button>
      <CommandDialog
        open={open}
        onOpenChange={changeOpen}
        title="Search actions"
        description="Choose a demonstration action."
      >
        <CommandInput
          aria-label="Search actions"
          placeholder="Search actions"
        />
        <CommandList>
          <CommandEmpty>No matches.</CommandEmpty>
          <CommandItem onSelect={() => changeOpen(false)}>
            Open item
          </CommandItem>
        </CommandList>
      </CommandDialog>
    </>
  );
}
export const CommandModal: Story = { render: () => <CommandModalDemo /> };
function ToastDemo() {
  const [saved, setSaved] = useState(false);
  return (
    <div>
      <Button
        onClick={() => {
          setSaved(true);
          toast.success("Demonstration saved", {
            description: "This changes only the local story.",
            action: { label: "Undo", onClick: () => setSaved(false) },
          });
        }}
      >
        Show saved notice
      </Button>
      <p aria-live="polite" className="mt-3">
        {saved ? "Demonstration saved" : "No changes saved"}
      </p>
      <Toaster closeButton />
    </div>
  );
}
export const Notifications: Story = { render: () => <ToastDemo /> };
