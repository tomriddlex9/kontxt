import Link from "next/link";
import type { ContextDetail } from "@/lib/contracts/models";
import { Panel } from "@/components/shared/panel";
export function VersionRail({
  versions,
  current,
  tab = "overview",
}: {
  versions?: ContextDetail["versions"];
  current: string;
  tab?: string;
}) {
  return (
    <Panel className="p-4">
      <h2 className="text-sm font-semibold">Versions</h2>
      <ul className="mt-3 space-y-2">
        {versions?.map((version) => (
          <li key={version.version}>
            <Link
              aria-current={current === version.version ? "page" : undefined}
              className="text-sm underline"
              href={`?v=${encodeURIComponent(version.version)}&tab=${encodeURIComponent(tab)}`}
            >
              v{version.version} · {version.state.replaceAll("_", " ")}
            </Link>
          </li>
        ))}
      </ul>
      {!versions?.length && (
        <p className="mt-2 text-sm">
          v{current} · Version history not available
        </p>
      )}
    </Panel>
  );
}
