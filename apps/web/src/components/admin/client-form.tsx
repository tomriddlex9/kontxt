"use client";
import { useForm } from "react-hook-form";
import type {
  ApiClient,
  CreateApiClient,
  Domain,
} from "@/lib/contracts/models";
import { useWorkspace } from "@/lib/hooks/use-workspace";
import { Panel } from "@/components/shared/panel";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
export function ClientForm({
  initial,
  pending,
  onSave,
  onCancel,
}: {
  initial?: ApiClient;
  pending: boolean;
  onSave: (body: CreateApiClient) => void;
  onCancel: () => void;
}) {
  const { contexts, employees, user } = useWorkspace();
  const form = useForm<CreateApiClient>({
    defaultValues: initial
      ? {
          name: initial.name,
          kind: initial.kind,
          domains: initial.domains,
          contextIds: initial.contextIds,
          employeeIds: initial.employeeIds,
          rateLimitPerSecond: initial.rateLimitPerSecond,
        }
      : {
          name: "",
          kind: "app",
          domains: [user.domains[0] as Domain],
          contextIds: [],
          employeeIds: [],
          rateLimitPerSecond: 20,
        },
  });
  const domains = form.watch("domains");
  const availableContexts = contexts.filter((context) =>
    domains.includes(context.domain),
  );
  return (
    <Panel className="mb-4 p-4">
      <h2 className="font-semibold">
        {initial ? `Edit ${initial.name}` : "Register an app or agent"}
      </h2>
      <p className="mt-2 text-sm text-ink-2">
        Choose explicit Contexts and people. Machine callers execute Live
        versions and have no Studio administration or Preview permissions. Scope
        changes invalidate existing grants.
      </p>
      <form
        className="mt-4 space-y-4"
        onSubmit={form.handleSubmit((values) =>
          onSave({
            ...values,
            contextIds: values.contextIds.filter((id) =>
              availableContexts.some((context) => context.id === id),
            ),
          }),
        )}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="text-sm">
            Client name
            <Input
              {...form.register("name", {
                required: true,
                minLength: 2,
                maxLength: 120,
              })}
            />
          </label>
          <label className="text-sm">
            Caller type
            <Select
              aria-label="Caller type"
              className="mt-1 w-full"
              disabled={Boolean(initial)}
              {...form.register("kind")}
            >
              <option value="app">App</option>
              <option value="agent">Agent</option>
            </Select>
          </label>
          <label className="text-sm">
            Requests per second
            <Input
              type="number"
              min={1}
              max={100}
              {...form.register("rateLimitPerSecond", {
                valueAsNumber: true,
                min: 1,
                max: 100,
                required: true,
              })}
            />
          </label>
        </div>
        <fieldset className="flex flex-wrap gap-3">
          <legend className="mb-2 text-sm font-medium">Domains</legend>
          {user.domains.map((domain) => (
            <label className="text-sm" key={domain}>
              <input
                type="checkbox"
                className="mr-2"
                value={domain}
                {...form.register("domains", {
                  validate: (values) => values.length > 0,
                })}
              />
              {domain}
            </label>
          ))}
        </fieldset>
        <fieldset className="min-w-0">
          <legend className="mb-2 text-sm font-medium">Allowed Contexts</legend>
          <div className="grid max-h-52 grid-cols-1 gap-2 overflow-auto rounded border border-line p-3 sm:grid-cols-2">
            {availableContexts.map((context) => (
              <label className="text-sm" key={context.id}>
                <input
                  type="checkbox"
                  className="mr-2"
                  value={context.id}
                  {...form.register("contextIds", {
                    validate: (values) =>
                      values.some((id) =>
                        availableContexts.some((context) => context.id === id),
                      ),
                  })}
                />
                {context.name}{" "}
                <span className="text-xs text-ink-2">
                  {context.domain} · {context.state}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="min-w-0">
          <legend className="mb-2 text-sm font-medium">Allowed people</legend>
          <div className="grid max-h-52 grid-cols-1 gap-2 overflow-auto rounded border border-line p-3 sm:grid-cols-2">
            {employees
              .filter((person) => !person.id.startsWith("TEST_"))
              .map((person) => (
                <label className="text-sm" key={person.id}>
                  <input
                    type="checkbox"
                    className="mr-2"
                    value={person.id}
                    {...form.register("employeeIds", {
                      validate: (values) => values.length > 0,
                    })}
                  />
                  {person.name}{" "}
                  <span className="text-xs text-ink-2">{person.id}</span>
                </label>
              ))}
          </div>
        </fieldset>
        {Object.keys(form.formState.errors).length > 0 && (
          <p role="alert" className="text-sm text-bad">
            Enter a name, select at least one domain, Context and person, and
            use a rate from 1 to 100.
          </p>
        )}
        <div className="flex gap-2">
          <Button type="submit" disabled={pending}>
            {pending
              ? "Saving…"
              : initial
                ? "Save client scopes"
                : "Create client"}
          </Button>
          <Button onClick={onCancel}>Cancel</Button>
        </div>
      </form>
    </Panel>
  );
}
