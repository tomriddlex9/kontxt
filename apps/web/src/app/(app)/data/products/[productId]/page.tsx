import { notFound } from "next/navigation";
import { bootstrap } from "@/lib/server/studio";
export default async function ProductPage({
  params,
}: {
  params: Promise<{ productId: string }>;
}) {
  const { productId } = await params;
  const { dataProducts } = await bootstrap();
  const product = dataProducts.find((p) => p.id === productId);
  if (!product) notFound();
  return (
    <div>
      <h1 className="text-2xl font-semibold">{product.name}</h1>
      <p className="mt-2 text-sm text-ink-2">
        Owned by {product.owner} · Access: {product.access}
      </p>
      <p className="mt-2 text-sm text-ink-2">
        Request access for a specific Context from its Assembly Data step.
      </p>
      <div className="mt-6 overflow-auto rounded-lg border border-line bg-raised">
        <table className="w-full text-left text-sm">
          <thead>
            <tr>
              <th className="p-3">Field</th>
              <th className="p-3">Type</th>
              <th className="p-3">Description</th>
            </tr>
          </thead>
          <tbody>
            {product.tables.flatMap((t) =>
              t.fields.map((f) => (
                <tr key={f.id} className="border-t border-line">
                  <td className="p-3">
                    {f.name}
                    {f.pii && (
                      <span className="ml-2 text-xs text-ink-2">
                        Personal data
                      </span>
                    )}
                  </td>
                  <td className="p-3">{f.type}</td>
                  <td className="p-3 text-ink-2">{f.description}</td>
                </tr>
              )),
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
