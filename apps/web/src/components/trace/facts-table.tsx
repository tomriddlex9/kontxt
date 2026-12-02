import type { ContextPackage } from "@/lib/contracts/models";
import { formatDate } from "@/lib/format";
export function FactsTable({ facts }: { facts: ContextPackage["facts"] }) {
  return facts.length ? (
    <div className="mt-3 overflow-auto">
      <table className="w-full text-left text-xs">
        <thead>
          <tr>
            <th className="p-2">Fact</th>
            <th className="p-2">Value</th>
            <th className="p-2">Source and freshness</th>
          </tr>
        </thead>
        <tbody>
          {facts.map((f) => (
            <tr key={f.term} className="border-t border-line">
              <td className="p-2">{f.term}</td>
              <td className="p-2">
                {String(f.value ?? "Missing")} {f.value != null ? f.unit : ""}
              </td>
              <td className="p-2">
                {f.source} · {formatDate(f.as_of)} {f.cached ? "(cached)" : ""}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <p className="mt-3 text-sm text-ink-2">
      No facts were recorded in this package.
    </p>
  );
}
