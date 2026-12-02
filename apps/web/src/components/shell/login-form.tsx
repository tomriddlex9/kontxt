"use client";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useUi } from "@/lib/store";
import { useRouter } from "next/navigation";
import { api, json } from "@/lib/api/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Logo } from "@/components/shared/logo";
import { ErrorState } from "@/components/shared/error-state";
import {
  BookOpen,
  Database,
  Eye,
  EyeOff,
  GitBranch,
  ShieldCheck,
} from "lucide-react";
export function LoginForm() {
  const router = useRouter();
  const client = useQueryClient();
  const [error, setError] = useState<unknown>();
  const [pending, setPending] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  useEffect(() => setHydrated(true), []);
  return (
    <main
      id="main"
      className="grid min-h-dvh lg:grid-cols-[minmax(360px,0.85fr)_1.15fr]"
    >
      <section
        className="hidden flex-col justify-between border-r border-nav-line bg-nav p-10 text-nav-ink lg:flex xl:p-16"
        aria-label="About Context Studio"
      >
        <div className="flex items-center gap-3">
          <Logo className="size-9" />
          <div>
            <p className="text-sm font-semibold">Context Studio</p>
            <p className="text-xs text-nav-ink-2">by Helio</p>
          </div>
        </div>
        <div className="max-w-md py-16">
          <h2 className="text-[32px] leading-10 font-semibold">
            From policy to a clear answer.
          </h2>
          <p className="mt-4 text-sm leading-6 text-nav-ink-2">
            Assemble approved policies and business facts. Keep every answer
            connected to its rules, sources and owners.
          </p>
          <div className="mt-10 space-y-5">
            {[
              {
                icon: BookOpen,
                title: "Start with approved knowledge",
                body: "Pin the policy versions that apply.",
              },
              {
                icon: Database,
                title: "Connect the facts",
                body: "Map business data with scoped access.",
              },
              {
                icon: GitBranch,
                title: "Review, test and publish",
                body: "People approve. Rules produce outcomes.",
              },
            ].map(({ icon: Icon, title, body }) => (
              <div key={title} className="flex gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-md border border-nav-line bg-nav-2">
                  <Icon className="size-4 text-nav-ink" aria-hidden />
                </span>
                <div>
                  <h3 className="text-[13px] font-medium">{title}</h3>
                  <p className="mt-1 text-xs leading-5 text-nav-ink-2">
                    {body}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
        <p className="flex items-center gap-2 text-xs text-nav-ink-2">
          <ShieldCheck className="size-4" aria-hidden />
          Correct. Explainable. Governed.
        </p>
      </section>
      <div className="flex min-w-0 flex-col items-center justify-center px-5 py-10 sm:px-10">
        <div className="mb-8 flex items-center gap-2.5 self-start lg:hidden">
          <Logo className="size-8" />
          <span className="text-sm font-semibold">
            Context Studio{" "}
            <span className="font-normal text-ink-2">by Helio</span>
          </span>
        </div>
        <form
          method="post"
          data-hydrated={hydrated}
          className="w-full max-w-sm space-y-5 rounded-lg border border-line bg-raised p-6 sm:p-8"
          onSubmit={async (event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const passwordField = event.currentTarget.elements.namedItem(
              "password",
            ) as HTMLInputElement;
            passwordField.value = "";
            setPending(true);
            setError(undefined);
            try {
              const result = await api<{
                user: { mustChangePassword: boolean };
              }>(
                "/auth/login",
                json({
                  email: form.get("email"),
                  password: form.get("password"),
                }),
              );
              client.clear();
              useUi.getState().setPreviewAs(null);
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
          <div>
            <h1 className="text-2xl font-semibold">
              Sign in to Context Studio
            </h1>
            <p className="mt-2 text-sm text-ink-2">
              Use your organization account to assemble and run governed
              Contexts.
            </p>
          </div>
          {process.env.NODE_ENV === "development" &&
            process.env.NEXT_PUBLIC_MOCKS === "on" && (
              <p className="rounded border border-info/30 bg-info-wash p-3 text-xs">
                Mock fixture mode: use owner@context.local,
                reviewer@context.local or data@context.local with
                fixture-password.
              </p>
            )}
          <label className="block text-sm">
            Email
            <Input
              className="mt-1.5 h-10"
              name="email"
              type="email"
              autoComplete="username"
              required
            />
          </label>
          <div>
            <label htmlFor="login-password" className="block text-sm">
              Password
            </label>
            <div className="relative mt-1.5">
              <Input
                id="login-password"
                className="h-10 pr-11"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                required
                minLength={8}
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                onClick={() => setShowPassword((value) => !value)}
                className="absolute inset-y-0 right-0 grid w-10 place-items-center rounded-r-md text-ink-2 hover:text-ink"
              >
                {showPassword ? (
                  <EyeOff className="size-4" aria-hidden />
                ) : (
                  <Eye className="size-4" aria-hidden />
                )}
              </button>
            </div>
          </div>
          {error != null && <ErrorState error={error} />}
          <Button
            className="h-10 w-full"
            type="submit"
            variant="primary"
            disabled={pending || !hydrated}
          >
            {pending ? "Signing in…" : "Sign in"}
          </Button>
        </form>
        <p className="mt-5 max-w-sm text-center text-xs text-ink-2">
          Need access? Contact your platform administrator.
        </p>
      </div>
    </main>
  );
}
