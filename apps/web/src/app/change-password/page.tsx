"use client";
import { useState } from "react";
import { api, json } from "@/lib/api/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorState } from "@/components/shared/error-state";
export default function ChangePasswordPage() {
  const [error, setError] = useState<unknown>();
  const [pending, setPending] = useState(false);
  return (
    <main className="mx-auto max-w-md p-6">
      <h1 className="mb-6 text-2xl font-semibold">Change your password</h1>
      <form
        method="post"
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setPending(true);
          const form = new FormData(e.currentTarget);
          e.currentTarget
            .querySelectorAll<HTMLInputElement>('input[type="password"]')
            .forEach((field) => (field.value = ""));
          try {
            await api(
              "/auth/change-password",
              json({
                currentPassword: form.get("current"),
                newPassword: form.get("password"),
              }),
            );
            window.location.assign("/");
          } catch (err) {
            setError(err);
          } finally {
            setPending(false);
          }
        }}
      >
        <label className="block">
          Current password
          <Input
            name="current"
            type="password"
            autoComplete="current-password"
            required
          />
        </label>
        <label className="block">
          New password
          <Input
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={12}
            required
          />
        </label>
        {error != null && <ErrorState error={error} />}
        <Button disabled={pending} type="submit">
          {pending ? "Saving…" : "Change password"}
        </Button>
      </form>
    </main>
  );
}
