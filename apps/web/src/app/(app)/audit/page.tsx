import { requireSession } from "@/lib/server/studio";
import { AuditView } from "@/components/admin/audit-view";
export default async function AuditPage() {
  const { user } = await requireSession();
  if (!user.roles.some((role) => ["admin", "domain_admin"].includes(role)))
    return (
      <div role="alert">
        <h1 className="text-xl font-semibold">Access required</h1>
        <p className="mt-2 text-sm text-ink-2">
          A domain administrator must review scoped audit events.
        </p>
      </div>
    );
  return <AuditView />;
}
