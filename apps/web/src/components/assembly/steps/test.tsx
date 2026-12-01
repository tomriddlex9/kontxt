"use client";
import type { AssemblyState } from "@/lib/contracts/models";
import { Panel, PanelHeader } from "@/components/shared/panel";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { OutcomePill } from "@/components/shared/outcome-pill";
export function TestStep({
  results,
  running,
  onRun,
}: {
  results: AssemblyState["tests"];
  running: boolean;
  onRun: () => void;
}) {
  return (
    <Panel>
      <PanelHeader
        title="Examples"
        description="Run this version through the same Orchestrator used for live answers, with test data."
        actions={
          <Button onClick={onRun} disabled={running}>
            {running ? "Running…" : "Run examples"}
          </Button>
        }
      />
      {!results ? (
        <p className="p-4 text-sm text-ink-2">
          Examples have not been run for this working copy.
        </p>
      ) : (
        <>
          <div className="border-b border-line p-4">
            <Badge tone={results.pass === results.total ? "brand" : "bad"}>
              {results.pass}/{results.total} pass
            </Badge>
            <p className="mt-2 text-xs text-ink-2">
              Coverage:{" "}
              {results.coverage.complete
                ? "Complete"
                : "Incomplete; add examples before publishing"}
            </p>
          </div>
          <div className="overflow-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr>
                  <th className="p-3">Example</th>
                  <th className="p-3">Expected</th>
                  <th className="p-3">Result</th>
                </tr>
              </thead>
              <tbody>
                {results.results.map((row) => (
                  <tr className="border-t border-line" key={row.id}>
                    <td className="p-3">
                      {row.label}
                      <p className="text-xs text-ink-2">{row.headline}</p>
                    </td>
                    <td className="p-3">
                      <OutcomePill outcome={row.expected} />
                    </td>
                    <td className="p-3">
                      <Badge tone={row.pass ? "brand" : "bad"}>
                        {row.pass ? "Pass" : "Fail"}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Panel>
  );
}
