import { redirect } from "next/navigation";
import { requireSession } from "@/lib/server/studio";
export default async function Home() {
  const { user } = await requireSession();
  redirect(
    user.roles.some((r) =>
      ["admin", "owner", "context_owner", "reviewer", "domain_admin"].includes(
        r,
      ),
    )
      ? "/contexts"
      : "/ask",
  );
}
