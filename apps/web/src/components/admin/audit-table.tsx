import type { AuditEvent } from "@/lib/contracts/models";
import { EngineerOnly } from "@/components/shared/engineer";
export function AuditTable({ events }: { events: AuditEvent[] }) {
  return (
    <div className="overflow-auto rounded-lg border border-line bg-raised">
      <table className="w-full text-left text-xs">
        <thead>
          <tr>
            <th className="p-3">When</th>
            <th className="p-3">Who</th>
            <th className="p-3">Action</th>
            <th className="p-3">Object</th>
          </tr>
        </thead>
        <tbody>
          {events.map((row) => (
            <tr key={row.id} className="border-t border-line">
              <td className="p-3">{row.at}</td>
              <td className="p-3">{row.actor}</td>
              <td className="p-3">{row.action}</td>
              <td className="p-3">
                {row.objectRef}
                <EngineerOnly>
                  <p className="mt-2 font-mono">{row.hash}</p>
                </EngineerOnly>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {events.length === 0 && (
        <p className="p-4 text-sm text-ink-2">
          No audit events are visible in your scope.
        </p>
      )}
    </div>
  );
}
