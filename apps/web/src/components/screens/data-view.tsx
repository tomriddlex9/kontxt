"use client";
import Link from "next/link";
import { toast } from "sonner";
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useWorkspace, useRefreshWorkspace } from "@/lib/hooks/use-workspace";
import { api } from "@/lib/api/client";
import type {
  DataProductWrite,
  GlossaryWrite,
  Mapping,
  AppUser,
  Domain,
} from "@/lib/contracts/models";
import {
  DataProductWriteSchema,
  GlossaryWriteSchema,
} from "@/lib/contracts/schemas";
import { useUi } from "@/lib/store";
import { PageHeader } from "@/components/shared/page-header";
import { ErrorState } from "@/components/shared/error-state";
import { EngineerOnly } from "@/components/shared/engineer";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Panel, PanelHeader } from "@/components/shared/panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty } from "@/components/shared/empty";
import { MappingCanvas } from "@/components/mapping/canvas";
import { ContractEditor } from "@/components/assembly/contract-editor";
import { useRouter, useSearchParams } from "next/navigation";
import { Database } from "lucide-react";
import { SourcesView } from "./sources-view";
export function DataView({ tab }: { tab: string }) {
  const { dataProducts, glossary, findField, allFields, kps, user } =
    useWorkspace();
  const refresh = useRefreshWorkspace();
  const domain = useUi((s) => s.domain);
  const params = useSearchParams();
  const router = useRouter();
  const [product, setProduct] = useState<DataProductWrite>();
  const [term, setTerm] = useState<GlossaryWrite>();
  const canEdit = user.roles.some((role) =>
    ["admin", "domain_admin", "data_owner"].includes(role),
  );
  const owners = useQuery({
    queryKey: ["data-owners"],
    queryFn: () => api<AppUser[]>("/data-owners"),
    enabled: canEdit && tab !== "sources",
  });
  const write = useMutation({
    mutationFn: ({
      path,
      body,
      exists,
    }: {
      path: string;
      body: DataProductWrite | GlossaryWrite;
      exists: boolean;
    }) =>
      api(path, {
        method: exists ? "PUT" : "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: (_result, variables) => {
      toast.success(
        variables.path.includes("data-products")
          ? "Data product metadata saved"
          : "Business term saved",
      );
      setProduct(undefined);
      setTerm(undefined);
      void refresh();
    },
  });
  const mappings = Object.fromEntries(
    glossary.map((t) => [
      t.id,
      { termId: t.id, target: t.target, status: t.status },
    ]),
  );
  const saveMappings = useMutation({
    mutationFn: async (next: Record<string, Mapping>) => {
      for (const original of glossary) {
        const mapping = next[original.id];
        if (
          !mapping ||
          (JSON.stringify(mapping.target) === JSON.stringify(original.target) &&
            mapping.status === original.status)
        )
          continue;
        const body: GlossaryWrite = {
          term: { ...original, target: mapping.target, status: mapping.status },
          domain: original.domain ?? domain,
        };
        await api(`/glossary/${original.id}`, {
          method: "PUT",
          body: JSON.stringify(body),
        });
      }
    },
    onSuccess: () => toast.success("Mappings saved"),
    onSettled: () => void refresh(),
  });
  const createProduct = () =>
    setProduct({
      domain,
      ownerId:
        owners.data?.find((owner) => owner.id === user.id)?.id ??
        owners.data?.[0]?.id ??
        "",
      product: {
        id: `dp_${crypto.randomUUID().replaceAll("-", "")}`,
        name: "New data product",
        system: "Local catalog",
        owner: owners.data?.[0]?.name ?? user.name,
        access: "none",
        freshness: "Not connected",
        tables: [],
      },
    });
  const createTerm = () =>
    setTerm({
      domain,
      term: {
        id: `g_${crypto.randomUUID().replaceAll("-", "")}`,
        name: "New business term",
        type: "text",
        sourceKps: [],
        target: { kind: "none" },
        status: "unmapped",
        reason: "Awaiting review",
        reuse: 0,
      },
    });
  return (
    <>
      <PageHeader
        title="Data and glossary"
        description="Catalog metadata and business facts used by Contexts. Access grants are scoped separately and cannot be changed through catalog edits."
        actions={
          canEdit && tab !== "sources" ? (
            <div className="flex flex-wrap gap-2">
              <Button onClick={createProduct}>Add data product</Button>
              <Button onClick={createTerm}>Add business term</Button>
            </div>
          ) : undefined
        }
      />
      {(write.error || saveMappings.error) && (
        <ErrorState error={write.error ?? saveMappings.error} />
      )}{" "}
      {product && (
        <Panel className="mb-5 p-5">
          <h2 className="mb-3 text-sm font-semibold">Data product metadata</h2>
          <form
            className="grid gap-3 sm:grid-cols-2"
            onSubmit={(event) => {
              event.preventDefault();
              write.mutate({
                path: `/data-products${dataProducts.some((p) => p.id === product.product.id) ? `/${product.product.id}` : ""}`,
                body: DataProductWriteSchema.parse(product),
                exists: dataProducts.some((p) => p.id === product.product.id),
              });
            }}
          >
            <label className="text-sm">
              Product name
              <input
                className="mt-1 w-full rounded border border-line p-2"
                value={product.product.name}
                onChange={(e) =>
                  setProduct({
                    ...product,
                    product: { ...product.product, name: e.target.value },
                  })
                }
                required
              />
            </label>
            <label className="text-sm">
              Source system
              <input
                className="mt-1 w-full rounded border border-line p-2"
                value={product.product.system}
                onChange={(e) =>
                  setProduct({
                    ...product,
                    product: { ...product.product, system: e.target.value },
                  })
                }
                required
              />
            </label>
            <label className="text-sm">
              Domain
              <select
                className="ml-2 rounded border border-line bg-raised p-2"
                value={product.domain}
                onChange={(e) =>
                  setProduct({ ...product, domain: e.target.value as Domain })
                }
              >
                {user.domains.map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              Data owner
              <select
                className="ml-2 rounded border border-line bg-raised p-2"
                value={product.ownerId}
                onChange={(e) =>
                  setProduct({
                    ...product,
                    ownerId: e.target.value,
                    product: {
                      ...product.product,
                      owner:
                        owners.data?.find((o) => o.id === e.target.value)
                          ?.name ?? "",
                    },
                  })
                }
                required
              >
                <option value="">Choose a data owner</option>
                {owners.data?.map((owner) => (
                  <option key={owner.id} value={owner.id}>
                    {owner.name}
                  </option>
                ))}
              </select>
            </label>
            <p className="text-xs text-ink-2 sm:col-span-2">
              This registers catalog metadata. It does not connect a source or
              grant access.
            </p>
            <Button type="submit" disabled={write.isPending}>
              Save data product
            </Button>
            <Button onClick={() => setProduct(undefined)}>Cancel</Button>
          </form>
          <EngineerOnly>
            <div className="mt-4">
              <ContractEditor
                label="Product fields and metadata"
                value={product}
                schema={DataProductWriteSchema}
                onSave={(value) =>
                  write.mutate({
                    path: `/data-products${dataProducts.some((p) => p.id === value.product.id) ? `/${value.product.id}` : ""}`,
                    body: value,
                    exists: dataProducts.some((p) => p.id === value.product.id),
                  })
                }
              />
            </div>
          </EngineerOnly>
        </Panel>
      )}{" "}
      {term && (
        <Panel className="mb-5 p-5">
          <h2 className="mb-3 text-sm font-semibold">Business term</h2>
          <form
            className="grid gap-3 sm:grid-cols-2"
            onSubmit={(event) => {
              event.preventDefault();
              write.mutate({
                path: `/glossary${glossary.some((t) => t.id === term.term.id) ? `/${term.term.id}` : ""}`,
                body: GlossaryWriteSchema.parse(term),
                exists: glossary.some((t) => t.id === term.term.id),
              });
            }}
          >
            <label className="text-sm">
              Term name
              <input
                className="mt-1 w-full rounded border border-line p-2"
                value={term.term.name}
                onChange={(e) =>
                  setTerm({
                    ...term,
                    term: { ...term.term, name: e.target.value },
                  })
                }
                required
              />
            </label>
            <label className="text-sm">
              Type
              <select
                className="ml-2 rounded border border-line bg-raised p-2"
                value={term.term.type}
                onChange={(e) =>
                  setTerm({
                    ...term,
                    term: {
                      ...term.term,
                      type: e.target.value as GlossaryWrite["term"]["type"],
                    },
                  })
                }
              >
                {["text", "number", "date", "bool", "enum", "id"].map(
                  (type) => (
                    <option key={type}>{type}</option>
                  ),
                )}
              </select>
            </label>
            <fieldset className="sm:col-span-2">
              <legend className="mb-2 text-xs">
                Source Knowledge Products
              </legend>
              {kps.map((kp) => (
                <label className="mb-2 block text-sm" key={kp.id}>
                  <input
                    className="mr-2"
                    type="checkbox"
                    checked={term.term.sourceKps.includes(kp.id)}
                    onChange={(e) =>
                      setTerm({
                        ...term,
                        term: {
                          ...term.term,
                          sourceKps: e.target.checked
                            ? [...term.term.sourceKps, kp.id]
                            : term.term.sourceKps.filter((id) => id !== kp.id),
                        },
                      })
                    }
                  />
                  {kp.name}
                </label>
              ))}
            </fieldset>
            <Button type="submit" disabled={write.isPending}>
              Save business term
            </Button>
            <Button onClick={() => setTerm(undefined)}>Cancel</Button>
          </form>
          <EngineerOnly>
            <div className="mt-4">
              <ContractEditor
                label="Term metadata"
                value={term}
                schema={GlossaryWriteSchema}
                onSave={(value) =>
                  write.mutate({
                    path: `/glossary${glossary.some((t) => t.id === value.term.id) ? `/${value.term.id}` : ""}`,
                    body: value,
                    exists: glossary.some((t) => t.id === value.term.id),
                  })
                }
              />
            </div>
          </EngineerOnly>
        </Panel>
      )}
      <Tabs
        value={tab}
        onValueChange={(value) => {
          const p = new URLSearchParams(params.toString());
          p.set("tab", value);
          router.replace(`?${p}`);
        }}
      >
        <TabsList>
          <TabsTrigger value="sources">Sources</TabsTrigger>
          <TabsTrigger value="products">Data products</TabsTrigger>
          <TabsTrigger value="glossary">Glossary registry</TabsTrigger>
          <TabsTrigger value="canvas">Mapping canvas</TabsTrigger>
        </TabsList>
        <TabsContent value="sources">
          <SourcesView />
        </TabsContent>
        <TabsContent value="products">
          <div className="grid gap-4 md:grid-cols-2">
            {dataProducts.map((dp) => (
              <Panel key={dp.id}>
                <PanelHeader
                  title={
                    <span className="flex items-center gap-2">
                      <Database
                        className="size-4 shrink-0 text-ink-2"
                        aria-hidden
                      />
                      {dp.name}
                    </span>
                  }
                  description={dp.system}
                  actions={
                    <Badge
                      tone={
                        dp.access === "granted"
                          ? "brand"
                          : dp.access === "none"
                            ? "neutral"
                            : "warn"
                      }
                    >
                      {
                        {
                          granted: "Granted",
                          test: "Test only",
                          none: "No access",
                          requested: "Requested",
                        }[dp.access]
                      }
                    </Badge>
                  }
                />
                <div className="p-4 text-sm">
                  <p className="text-xs text-ink-2">
                    Owned by{" "}
                    <span className="font-medium text-ink">{dp.owner}</span>
                  </p>
                  <p className="mt-2 tabular text-[13px] text-ink-2">
                    {dp.tables.reduce((sum, t) => sum + t.fields.length, 0)}{" "}
                    available fields
                  </p>
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
                    <Link
                      className="underline"
                      href={`/data/products/${dp.id}`}
                    >
                      View fields and access
                    </Link>
                    {canEdit && (
                      <Button
                        size="sm"
                        onClick={() =>
                          setProduct({
                            product: dp,
                            domain: dp.domain ?? domain,
                            ownerId:
                              dp.ownerId ??
                              owners.data?.find(
                                (owner) => owner.name === dp.owner,
                              )?.id ??
                              owners.data?.find((owner) => owner.id === user.id)
                                ?.id ??
                              owners.data?.[0]?.id ??
                              "",
                          })
                        }
                      >
                        Edit metadata
                      </Button>
                    )}
                  </div>
                </div>
              </Panel>
            ))}
          </div>
          {dataProducts.length === 0 && (
            <Empty
              title="No data products"
              body="Configured data products will appear here."
              action={
                canEdit ? (
                  <Button onClick={createProduct}>Create data product</Button>
                ) : (
                  <Button asChild>
                    <Link href="/contexts">Review Contexts</Link>
                  </Button>
                )
              }
            />
          )}
        </TabsContent>
        <TabsContent value="glossary">
          <fieldset
            disabled={!canEdit || saveMappings.isPending}
            className="min-w-0 max-w-full overflow-auto rounded-lg border border-line bg-raised"
          >
            <table className="w-full text-left text-sm">
              <thead>
                <tr>
                  <th className="p-3">Business term</th>
                  <th className="p-3">Mapping</th>
                  <th className="p-3">Status</th>
                </tr>
              </thead>
              <tbody>
                {glossary.map((t) => (
                  <tr key={t.id} className="border-t border-line">
                    <td className="p-3">
                      {t.name}
                      {canEdit && (
                        <Button
                          className="ml-2"
                          size="sm"
                          onClick={() =>
                            setTerm({
                              term: t,
                              domain: t.domain ?? domain,
                            })
                          }
                        >
                          Edit term
                        </Button>
                      )}
                    </td>
                    <td className="p-3">
                      <select
                        aria-label={`Mapping for ${t.name}`}
                        className="max-w-64 rounded border border-line bg-raised p-2 text-xs"
                        value={
                          t.target.kind === "field"
                            ? t.target.fieldId
                            : t.target.kind
                        }
                        onChange={(event) => {
                          const target = event.target.value;
                          saveMappings.mutate({
                            ...mappings,
                            [t.id]: {
                              termId: t.id,
                              target:
                                target === "none"
                                  ? { kind: "none" }
                                  : target === "question"
                                    ? { kind: "question" }
                                    : { kind: "field", fieldId: target },
                              status:
                                target === "none" ? "unmapped" : "confirmed",
                            },
                          });
                        }}
                      >
                        <option value="none">Unmapped</option>
                        <option value="question">Ask the user</option>
                        {t.target.kind === "derived" && (
                          <option value="derived">Calculated value</option>
                        )}
                        {allFields()
                          .filter((f) => f.type === t.type)
                          .map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.dp.name} · {f.name}
                            </option>
                          ))}
                      </select>
                      <p className="mt-1 text-xs text-ink-2">
                        {t.target.kind === "field"
                          ? findField(t.target.fieldId)?.description
                          : t.reason}
                      </p>
                    </td>
                    <td className="p-3">
                      <Badge
                        tone={
                          t.status === "confirmed"
                            ? "brand"
                            : t.status === "suggested"
                              ? "info"
                              : "warn"
                        }
                      >
                        {t.status}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </fieldset>
        </TabsContent>
        <TabsContent value="canvas">
          <fieldset disabled={!canEdit || saveMappings.isPending}>
            <MappingCanvas
              terms={glossary}
              products={dataProducts}
              mappings={mappings}
              onChange={(next) => saveMappings.mutate(next)}
              accessRequested={[]}
              onRequestAccess={(id) => router.push(`/data/products/${id}`)}
              height={700}
            />
          </fieldset>
        </TabsContent>
      </Tabs>
    </>
  );
}
