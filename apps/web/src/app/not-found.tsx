import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-md pt-24 text-center">
      <h1 className="text-xl font-semibold">This page does not exist</h1>
      <p className="mt-2 text-sm text-ink-2">
        The Context or Knowledge Product may have been retired, or the link is
        wrong.
      </p>
      <Button asChild variant="primary" className="mt-6">
        <Link href="/contexts">Go to Contexts</Link>
      </Button>
    </div>
  );
}
