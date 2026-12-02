/** Adapted from the official shadcn/ui Radix registry (MIT). See README.md for source and API notes. */
"use client";

import { Toaster as Sonner } from "sonner";

type ToasterProps = React.ComponentProps<typeof Sonner>;

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      theme="light"
      className="toaster group"
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:bg-canvas group-[.toaster]:text-ink group-[.toaster]:border-line group-[.toaster]:shadow-[var(--shadow-pop)]",
          description: "group-[.toast]:text-ink-2",
          actionButton: "group-[.toast]:bg-ink group-[.toast]:text-white",
          cancelButton: "group-[.toast]:bg-sunken group-[.toast]:text-ink-2",
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
