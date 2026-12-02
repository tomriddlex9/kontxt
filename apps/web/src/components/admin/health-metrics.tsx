"use client";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import type { HealthMetrics } from "@/lib/contracts/models";
import { ChartContainer, ChartCaption } from "@/components/ui/chart";
import { Panel, PanelHeader } from "@/components/shared/panel";
export function HealthMetricsView({ metrics }: { metrics: HealthMetrics }) {
  const tiles = [
    ["Live answers", String(metrics.liveRuns)],
    [
      "Answer latency p95",
      metrics.p95Ms === null ? "No samples" : `${metrics.p95Ms.toFixed(1)} ms`,
    ],
    ["Can't decide", `${metrics.cantDecideRate.toFixed(1)}%`],
    [
      "Agent proposals accepted",
      metrics.agents.acceptanceRate === null
        ? "No proposals"
        : `${metrics.agents.acceptanceRate.toFixed(1)}%`,
    ],
  ];
  return (
    <div className="mt-5 space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map(([label, value]) => (
          <Panel className="p-4" key={label}>
            <p className="text-xs text-ink-2">{label}</p>
            <p className="mt-2 text-xl font-semibold tabular-nums">{value}</p>
          </Panel>
        ))}
      </div>
      <Panel className="p-4">
        <h2 className="text-sm font-semibold">Time per Orchestrator step</h2>
        {metrics.stepLatency.length > 0 ? (
          <>
            <ChartContainer
              className="mt-4"
              label="Measured p50 and p95 latency by Orchestrator step"
            >
              <BarChart
                data={metrics.stepLatency}
                layout="vertical"
                accessibilityLayer
                margin={{ left: 8, right: 20, top: 8, bottom: 8 }}
              >
                <CartesianGrid stroke="var(--color-line)" horizontal={false} />
                <XAxis
                  type="number"
                  tick={{ fill: "var(--color-ink-2)", fontSize: 12 }}
                />
                <YAxis
                  type="category"
                  dataKey="label"
                  width={165}
                  tick={{ fill: "var(--color-ink-2)", fontSize: 11 }}
                />
                <Tooltip
                  cursor={{ fill: "var(--color-sunken)" }}
                  contentStyle={{
                    background: "var(--color-raised)",
                    border: "1px solid var(--color-line)",
                    borderRadius: "var(--radius-lg)",
                    fontSize: 12,
                  }}
                />
                <Legend />
                <Bar dataKey="p50Ms" name="p50 (ms)" fill="var(--color-ink)" />
                <Bar
                  dataKey="p95Ms"
                  name="p95 (ms)"
                  fill="var(--color-ink-2)"
                />
              </BarChart>
            </ChartContainer>
            <details className="mt-3">
              <summary className="cursor-pointer text-xs">
                Latency table
              </summary>
              <div className="mt-2 overflow-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr>
                      <th className="p-2">Step</th>
                      <th className="p-2">p50 ms</th>
                      <th className="p-2">p95 ms</th>
                      <th className="p-2">Samples</th>
                      <th className="p-2">Errors</th>
                    </tr>
                  </thead>
                  <tbody>
                    {metrics.stepLatency.map((step) => (
                      <tr className="border-t border-line" key={step.n}>
                        <td className="p-2">{step.label}</td>
                        <td className="p-2">{step.p50Ms}</td>
                        <td className="p-2">{step.p95Ms}</td>
                        <td className="p-2">{step.samples}</td>
                        <td className="p-2">{step.errorCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </>
        ) : (
          <p className="mt-3 text-sm text-ink-2">
            No recorded live step timings in this window.
          </p>
        )}
        <ChartCaption>
          Measured from {metrics.windowStart} to {metrics.windowEnd}. Test runs
          are counted separately ({metrics.testRuns}).{" "}
          {metrics.truncated
            ? `This window is limited to ${metrics.sampleLimit} retained samples.`
            : "All retained samples in this window are included."}
        </ChartCaption>
      </Panel>
      <Panel>
        <PanelHeader title="Recorded outcomes" />
        {metrics.outcomes.length === 0 ? (
          <p className="p-4 text-sm text-ink-2">
            No live outcomes in this window.
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {metrics.outcomes.map((row, index) => (
              <li className="p-3 text-sm" key={index}>
                {row.type}: {row.status ?? "answered"} ·{" "}
                {Array.isArray(row.value)
                  ? row.value.join(", ")
                  : String(row.value ?? "Missing")}
                {row.unit && (
                  <span className="ml-2 text-xs text-ink-2">
                    Unit: {row.unit}
                  </span>
                )}
                <span className="ml-2 text-ink-2">{row.count} answers</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel>
          <PanelHeader title="Missing facts" />
          <ul className="divide-y divide-line">
            {metrics.missingReasons.map((reason) => (
              <li
                className="p-3 text-sm"
                key={`${reason.fact}:${reason.owner}`}
              >
                {reason.fact}
                <span className="ml-2 text-xs text-ink-2">
                  {reason.owner} · {reason.count}
                </span>
              </li>
            ))}
          </ul>
          {metrics.missingReasons.length === 0 && (
            <p className="p-4 text-sm text-ink-2">
              No missing facts in recorded live answers.
            </p>
          )}
        </Panel>
        <Panel>
          <PanelHeader title="Source freshness" />
          <ul className="divide-y divide-line">
            {metrics.freshness.map((source) => (
              <li className="p-3 text-sm" key={source.source}>
                {source.source}
                <p className="mt-1 text-xs text-ink-2">
                  {source.samples} recorded facts; {source.cachedCount} cached.
                  Oldest fact: {source.oldestAsOf}. Maximum recorded age:{" "}
                  {Math.round(source.maxAgeSeconds)} seconds.
                </p>
              </li>
            ))}
          </ul>
          {metrics.freshness.length === 0 && (
            <p className="p-4 text-sm text-ink-2">
              No source freshness samples.
            </p>
          )}
        </Panel>
      </div>
      <Panel className="p-4">
        <h2 className="text-sm font-semibold">Recorded operations</h2>
        <p className="mt-2 text-sm text-ink-2">
          Agent runs: {metrics.agents.runs}, failed: {metrics.agents.failed};
          proposals: {metrics.agents.proposed}, accepted:{" "}
          {metrics.agents.accepted}, rejected: {metrics.agents.rejected}.
        </p>
        <p className="mt-2 text-sm text-ink-2">
          Egress events applied: {metrics.egress.applied}; quarantined:{" "}
          {metrics.egress.quarantined}; last received:{" "}
          {metrics.egress.lastReceivedAt ?? "None recorded"}.
        </p>
      </Panel>
    </div>
  );
}
