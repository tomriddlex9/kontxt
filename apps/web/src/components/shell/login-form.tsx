"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api, json } from "@/lib/api/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Logo } from "@/components/shared/logo";
import { ErrorState } from "@/components/shared/error-state";
export function LoginForm() {
  const router = useRouter();
  const [error, setError] = useState<unknown>();
  const [pending, setPending] = useState(false);
  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <form
        className="w-full max-w-sm space-y-5 rounded-lg border border-line bg-raised p-6"
        onSubmit={async (event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          setPending(true);
          setError(undefined);
          try {
            const result = await api<{ user: { mustChangePassword: boolean } }>(
              "/auth/login",
              json({
                email: form.get("email"),
                password: form.get("password"),
              }),
            );
            router.replace(
              result.user.mustChangePassword ? "/change-password" : "/",
            );
            router.refresh();
          } catch (e) {
            setError(e);
          } finally {
            setPending(false);
          }
        }}
      >
        <Logo className="size-9" />
        <div>
          <h1 className="text-2xl font-semibold">Sign in to Context Studio</h1>
          <p className="mt-2 text-sm text-ink-2">
            Use your organization account to assemble and run governed Contexts.
          </p>
        </div>
        <label className="block text-sm">
          Email
          <Input
            className="mt-1"
            name="email"
            type="email"
            autoComplete="username"
            required
          />
        </label>
        <label className="block text-sm">
          Password
          <Input
            className="mt-1"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            minLength={8}
          />
        </label>
        {error != null && <ErrorState error={error} />}
        <Button
          className="w-full"
          type="submit"
          variant="primary"
          disabled={pending}
        >
          {pending ? "Signing in…" : "Sign in"}
        </Button>
      </form>
    </main>
  );
}
