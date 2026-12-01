import { requireSession, canAccess } from "@/lib/server/studio";
export default async function SectionLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user } = await requireSession();
  if (!canAccess(user.roles, "knowledge"))
    return (
      <div role="alert" className="rounded-lg border border-line bg-raised p-6">
        <h1 className="text-xl font-semibold">Access required</h1>
        <p className="mt-2 text-sm text-ink-2">
          Your role cannot open this area. Contact your administrator to request
          access.
        </p>
      </div>
    );
  return children;
}
