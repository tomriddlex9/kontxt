"use client";
import Link from "next/link";
import { useWorkspace } from "@/lib/hooks/use-workspace";
import { PageHeader } from "./page-header";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Panel, PanelHeader } from "@/components/shared/panel";
import { Badge } from "@/components/ui/badge";
import { Empty } from "./empty";
import { useRouter, useSearchParams } from "next/navigation";
export function DataView({ tab }: { tab: string }) {
  const { dataProducts, glossary, findField } = useWorkspace();
  const params = useSearchParams();
  const router = useRouter();
  return (
    <>
      <PageHeader
        title="Data and glossary"
        description="Local synthetic data products and the shared business term registry. Review and edit Context mappings in Assembly."
      />
      <Tabs
        value={tab}
        onValueChange={(value) => {
          const p = new URLSearchParams(params.toString());
          p.set("tab", value);
          router.replace(`?${p}`);
        }}
      >
        <TabsList>
          <TabsTrigger value="products">Data products</TabsTrigger>
          <TabsTrigger value="glossary">Glossary registry</TabsTrigger>
          <TabsTrigger value="canvas">Mapping overview</TabsTrigger>
        </TabsList>
        <TabsContent value="products">
          <div className="grid gap-4 md:grid-cols-2">
            {dataProducts.map((dp) => (
              <Panel key={dp.id}>
                <PanelHeader
                  title={dp.name}
                  description={`Owned by ${dp.owner}`}
                  actions={<Badge>{dp.access}</Badge>}
                />
                <div className="p-4 text-sm">
                  <p>
                    {dp.tables.reduce((sum, t) => sum + t.fields.length, 0)}{" "}
                    available fields
                  </p>
                  <Link
                    className="mt-3 inline-block underline"
                    href={`/data/products/${dp.id}`}
                  >
                    View fields and access
                  </Link>
                </div>
              </Panel>
            ))}
          </div>
          {dataProducts.length === 0 && (
            <Empty
              title="No data products"
              body="Configured data products will appear here."
            />
          )}
        </TabsContent>
        <TabsContent value="glossary">
          <div className="overflow-auto rounded-lg border border-line bg-raised">
            <table className="w-full text-left text-sm">
              <thead>
                <tr>
                  <th className="p-3">Business term</th>
                  <th className="p-3">Source</th>
                  <th className="p-3">Status</th>
                </tr>
              </thead>
              <tbody>
                {glossary.map((term) => (
                  <tr key={term.id} className="border-t border-line">
                    <td className="p-3">{term.name}</td>
                    <td className="p-3 text-ink-2">
                      {term.target.kind === "field"
                        ? findField(term.target.fieldId)?.name
                        : term.target.kind === "derived"
                          ? "Calculated value"
                          : term.target.kind === "question"
                            ? "Question input"
                            : "No mapping"}
                    </td>
                    <td className="p-3">
                      <Badge
                        tone={
                          term.status === "confirmed"
                            ? "brand"
                            : term.status === "suggested"
                              ? "info"
                              : "warn"
                        }
                      >
                        {term.status}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </TabsContent>
        <TabsContent value="canvas">
          <Panel className="p-5">
            <h2 className="text-sm font-semibold">Context mappings</h2>
            <p className="mt-2 text-sm text-ink-2">
              Open a Context in Assembly to review its mapping canvas, test and
              live access grants, and keyboard-accessible mapping table.
            </p>
            <Link
              href="/contexts"
              className="mt-3 inline-block text-sm underline"
            >
              Open Contexts
            </Link>
          </Panel>
        </TabsContent>
      </Tabs>
    </>
  );
}
