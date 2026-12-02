"use client";
import Link from "next/link";
import { useWorkspace } from "@/lib/hooks/use-workspace";
import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, json } from "@/lib/api/client";
import type {
  AdminUser,
  ServiceHealth,
  AuditEvent,
} from "@/lib/contracts/models";
import { ApiClients } from "@/components/admin/api-clients";
import { HealthMetricsView } from "@/components/admin/health-metrics";
import { PageHeader } from "@/components/shared/page-header";
import { ErrorState } from "@/components/shared/error-state";
import { AuditTable } from "@/components/admin/audit-table";
import { Panel, PanelHeader } from "@/components/shared/panel";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
const roles = [
  "asker",
  "context_owner",
  "reviewer",
  "policy_owner",
  "data_owner",
  "domain_admin",
  "admin",
];
export function AdminView({ tab }: { tab: string }) {
  const { dataProducts } = useWorkspace();
  const params = useSearchParams();
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [edit, setEdit] = useState<AdminUser>();
  const [reset, setReset] = useState<string>();
  const health = useQuery({
    queryKey: ["health"],
    queryFn: () => api<ServiceHealth>("/health"),
    refetchInterval: 30000,
  });
  const users = useQuery({
    queryKey: ["users"],
    queryFn: () => api<AdminUser[]>("/admin/users"),
  });
  const audit = useQuery({
    queryKey: ["audit"],
    queryFn: () => api<AuditEvent[]>("/audit"),
    enabled: tab === "audit",
  });
  const action = useMutation({
    mutationFn: ({
      path,
      body,
      method = "POST",
    }: {
      path: string;
      body: unknown;
      method?: string;
    }) => api(path, { ...json(body), method }),
    onSuccess: () => {
      toast.success("Account updated");
      setCreating(false);
      setEdit(undefined);
      setReset(undefined);
      void users.refetch();
      void audit.refetch();
    },
  });
  const setTab = (value: string) => {
    const p = new URLSearchParams(params.toString());
    p.set("tab", value);
    router.replace(`?${p}`);
  };
  return (
    <>
      <PageHeader
        title="Admin"
        description="Local accounts, measured service status and recorded audit events."
      />
      {action.error && <ErrorState error={action.error} />}
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="health">Health</TabsTrigger>
          <TabsTrigger value="users">Users and roles</TabsTrigger>
          <TabsTrigger value="audit">Access and audit</TabsTrigger>
          <TabsTrigger value="api">API and agents</TabsTrigger>
          <TabsTrigger value="models">Models</TabsTrigger>
          <TabsTrigger value="faq">FAQ</TabsTrigger>
        </TabsList>
        <TabsContent value="health">
          {health.error && (
            <ErrorState
              error={health.error}
              retry={() => void health.refetch()}
            />
          )}{" "}
          {health.data ? (
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              {[
                ["Studio API", health.data.status],
                ["Database", health.data.storage],
                ["Saved runs", String(health.data.runsStored)],
                [
                  "Providers",
                  health.data.productionIntegrations
                    ? "Production"
                    : "Local development",
                ],
              ].map(([label, value]) => (
                <Panel key={label} className="p-4">
                  <p className="text-xs text-ink-2">{label}</p>
                  <p className="mt-2 text-xl font-semibold">{value}</p>
                </Panel>
              ))}
            </div>
          ) : (
            <div
              role="status"
              aria-label="Loading health"
              className="h-32 animate-pulse rounded-lg bg-sunken"
            />
          )}
          {health.data?.metrics && (
            <HealthMetricsView metrics={health.data.metrics} />
          )}
          <Panel className="mt-5">
            <PanelHeader
              title="Data products"
              description="Scoped catalog metadata. Observed source freshness appears in the measurements above."
            />
            <div className="overflow-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr>
                    <th className="p-3">Product</th>
                    <th className="p-3">System</th>
                    <th className="p-3">Owner</th>
                    <th className="p-3">Catalog access</th>
                  </tr>
                </thead>
                <tbody>
                  {dataProducts.map((product) => (
                    <tr key={product.id} className="border-t border-line">
                      <td className="p-3">
                        <Link
                          className="underline"
                          href={`/data/products/${product.id}`}
                        >
                          {product.name}
                        </Link>
                      </td>
                      <td className="p-3">{product.system}</td>
                      <td className="p-3">{product.owner}</td>
                      <td className="p-3">
                        {
                          {
                            granted: "Granted",
                            test: "Test only",
                            requested: "Requested",
                            none: "No access",
                          }[product.access]
                        }
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {dataProducts.length === 0 && (
              <p className="p-4 text-sm text-ink-2">No scoped data products.</p>
            )}
          </Panel>
        </TabsContent>
        <TabsContent value="users">
          {users.error && <ErrorState error={users.error} />}
          <div className="mb-4 flex justify-end">
            <Button onClick={() => setCreating(!creating)}>Create user</Button>
          </div>
          {creating && (
            <Panel className="mb-4 p-4">
              <h2 className="text-sm font-semibold">Create a local account</h2>
              <form
                method="post"
                className="mt-3 grid gap-3 sm:grid-cols-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  e.currentTarget
                    .querySelectorAll<HTMLInputElement>(
                      'input[type="password"]',
                    )
                    .forEach((field) => (field.value = ""));
                  action.mutate({
                    path: "/admin/users",
                    body: {
                      email: f.get("email"),
                      name: f.get("name"),
                      password: f.get("password"),
                      roles: [f.get("role")],
                      domains: [f.get("domain")],
                      employeeId: f.get("employeeId") || null,
                    },
                  });
                }}
              >
                <label className="text-sm">
                  Name
                  <Input name="name" required />
                </label>
                <label className="text-sm">
                  Email
                  <Input
                    name="email"
                    type="email"
                    required
                    autoComplete="off"
                  />
                </label>
                <label className="text-sm">
                  Temporary password
                  <Input
                    name="password"
                    type="password"
                    minLength={12}
                    required
                    autoComplete="new-password"
                  />
                </label>
                <label className="text-sm">
                  Employee ID (optional)
                  <Input name="employeeId" />
                </label>
                <label className="text-sm">
                  Role
                  <Select name="role" className="ml-2">
                    {roles.map((r) => (
                      <option key={r} value={r}>
                        {r.replaceAll("_", " ")}
                      </option>
                    ))}
                  </Select>
                </label>
                <label className="text-sm">
                  Domain
                  <Select name="domain" className="ml-2">
                    <option>HR</option>
                    <option>IT</option>
                    <option>Finance</option>
                  </Select>
                </label>
                <p className="text-xs text-ink-2">
                  The user must change this password at first sign-in.
                </p>
                <Button type="submit" disabled={action.isPending}>
                  Create account
                </Button>
              </form>
            </Panel>
          )}
          <div className="overflow-auto rounded-lg border border-line bg-raised">
            <table className="w-full text-left text-sm">
              <thead>
                <tr>
                  <th className="p-3">Person</th>
                  <th className="p-3">Roles and domains</th>
                  <th className="p-3">Account</th>
                  <th className="p-3">Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.data?.map((u) => (
                  <tr key={u.id} className="border-t border-line">
                    <td className="p-3">
                      {u.name}
                      <p className="text-xs text-ink-2">{u.email}</p>
                    </td>
                    <td className="p-3">
                      {u.roles.join(", ").replaceAll("_", " ")}
                      <p className="text-xs text-ink-2">
                        {u.domains.join(", ")}
                      </p>
                    </td>
                    <td className="p-3">
                      <Badge tone={u.active ? "brand" : "warn"}>
                        {u.active ? "Active" : "Disabled"}
                      </Badge>
                    </td>
                    <td className="p-3">
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" onClick={() => setEdit(u)}>
                          Edit roles
                        </Button>
                        <Button size="sm" onClick={() => setReset(u.id)}>
                          Reset password
                        </Button>
                        <Button
                          size="sm"
                          disabled={action.isPending}
                          onClick={() =>
                            action.mutate({
                              path: `/admin/users/${u.id}`,
                              method: "PATCH",
                              body: { active: !u.active },
                            })
                          }
                        >
                          {u.active ? "Disable" : "Enable"}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {edit && (
            <Panel className="mt-4 p-4">
              <h2 className="text-sm font-semibold">Roles for {edit.name}</h2>
              <form
                method="post"
                className="mt-3 space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  e.currentTarget
                    .querySelectorAll<HTMLInputElement>(
                      'input[type="password"]',
                    )
                    .forEach((field) => (field.value = ""));
                  action.mutate({
                    path: `/admin/users/${edit.id}`,
                    method: "PATCH",
                    body: {
                      roles: f.getAll("roles"),
                      domains: f.getAll("domains"),
                    },
                  });
                }}
              >
                <fieldset className="flex flex-wrap gap-3">
                  <legend className="mb-2 text-xs text-ink-2">Roles</legend>
                  {roles.map((r) => (
                    <label key={r} className="text-sm">
                      <input
                        className="mr-1"
                        type="checkbox"
                        name="roles"
                        value={r}
                        defaultChecked={edit.roles.includes(r)}
                      />
                      {r.replaceAll("_", " ")}
                    </label>
                  ))}
                </fieldset>
                <fieldset className="flex gap-3">
                  <legend className="mb-2 text-xs text-ink-2">Domains</legend>
                  {["HR", "Finance", "IT"].map((d) => (
                    <label key={d} className="text-sm">
                      <input
                        className="mr-1"
                        type="checkbox"
                        name="domains"
                        value={d}
                        defaultChecked={edit.domains.includes(d)}
                      />
                      {d}
                    </label>
                  ))}
                </fieldset>
                <Button type="submit" disabled={action.isPending}>
                  Save roles
                </Button>
                <Button className="ml-2" onClick={() => setEdit(undefined)}>
                  Cancel
                </Button>
              </form>
            </Panel>
          )}
          {reset && (
            <Panel className="mt-4 p-4">
              <form
                method="post"
                className="flex flex-wrap items-end gap-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  e.currentTarget
                    .querySelectorAll<HTMLInputElement>(
                      'input[type="password"]',
                    )
                    .forEach((field) => (field.value = ""));
                  action.mutate({
                    path: `/admin/users/${reset}/reset-password`,
                    body: { password: f.get("password") },
                  });
                }}
              >
                <label className="text-sm">
                  New temporary password
                  <Input
                    name="password"
                    type="password"
                    minLength={12}
                    autoComplete="new-password"
                    required
                  />
                </label>
                <Button type="submit" disabled={action.isPending}>
                  Reset password
                </Button>
                <Button onClick={() => setReset(undefined)}>Cancel</Button>
              </form>
            </Panel>
          )}
        </TabsContent>
        <TabsContent value="audit">
          {audit.error && <ErrorState error={audit.error} />}
          {audit.data && <AuditTable events={audit.data} />}
        </TabsContent>
        <TabsContent value="api">
          <ApiClients />
        </TabsContent>
        <TabsContent value="models">
          <Panel className="p-5">
            <h2 className="text-sm font-semibold">Development agent adapter</h2>
            <p className="mt-2 text-sm text-ink-2">
              Assembly proposals currently use deterministic development
              adapters. Model provider integrations remain unconfigured. Rules
              evaluate all runtime outcomes.
            </p>
          </Panel>
        </TabsContent>
        <TabsContent value="faq">
          <Panel>
            <PanelHeader title="How answers stay governed" />
            <div className="space-y-3 p-4 text-sm">
              <p>
                Rules decide outcomes. Agents only propose assembly changes.
              </p>
              <p>
                Live versions keep their approved rules and source versions
                until a working copy is tested and approved.
              </p>
              <p>
                Missing required facts produce “Can&apos;t decide” with the
                responsible owner.
              </p>
            </div>
          </Panel>
        </TabsContent>
      </Tabs>
    </>
  );
}
