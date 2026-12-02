"use client";
import { useState, useEffect } from "react";
import { FileText } from "lucide-react";
import type { Context } from "@/lib/types";
import { useWorkspace } from "@/lib/hooks/use-workspace";
import { Panel, PanelHeader } from "@/components/shared/panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EngineerOnly, Code } from "@/components/shared/engineer";

export function KnowledgeStep({
  d,
  confirmed,
  onConfirm,
  onPins,
  onUpgrade,
}: {
  d: Context;
  confirmed: string[];
  onConfirm: (key: string) => void;
  onPins: (pins: Context["pins"]) => void;
  onUpgrade: (kpId: string, version: string, reason: string) => void;
}) {
  const { findKp, kps } = useWorkspace();
  const [pins, setPins] = useState(d.pins);
  useEffect(() => setPins(d.pins), [d.pins]);
  const updatePins = (value: Context["pins"]) => {
    setPins(value);
    onPins(value);
  };
  const [upgrades, setUpgrades] = useState<Record<string, string>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  return (
    <div className="space-y-4">
      <label className="block text-sm">
        Add a Knowledge Product
        <select
          aria-label="Add Knowledge Product"
          className="ml-2 max-w-full rounded border border-line bg-raised p-2"
          value=""
          onChange={(event) => {
            const kp = kps.find((k) => k.id === event.target.value);
            if (kp)
              updatePins([
                ...pins,
                {
                  kpId: kp.id,
                  version: kp.version,
                  ruleIds: kp.rules.map((r) => r.id),
                },
              ]);
          }}
        >
          <option value="">Choose a Live Knowledge Product</option>
          {kps
            .filter(
              (k) => k.state === "live" && !pins.some((p) => p.kpId === k.id),
            )
            .map((k) => (
              <option key={k.id} value={k.id}>
                {k.name}
              </option>
            ))}
        </select>
      </label>
      {pins.map((p) => {
        const kp = findKp(p.kpId);
        if (!kp) return null;
        const rules = kp.rules.filter((r) => p.ruleIds.includes(r.id));
        return (
          <Panel key={p.kpId}>
            <PanelHeader
              title={kp.name}
              description={`Pinned v${p.version}${kp.version !== p.version ? `, v${kp.version} is live in the KP app` : ""}. Owner: ${kp.owner}`}
            />
            <details className="border-b border-line p-4">
              <summary className="cursor-pointer text-sm font-medium">
                Choose rules and policy version
              </summary>
              <label className="mt-3 block text-xs">
                Pinned version
                <select
                  aria-label={`Pinned version for ${kp.name}`}
                  className="ml-2 rounded border border-line bg-raised p-2"
                  value={upgrades[p.kpId] ?? p.version}
                  onChange={(event) =>
                    setUpgrades({ ...upgrades, [p.kpId]: event.target.value })
                  }
                >
                  {Array.from(
                    new Set([
                      p.version,
                      kp.version,
                      ...kp.versions.map((v) => v.version),
                    ]),
                  ).map((version) => (
                    <option key={version}>{version}</option>
                  ))}
                </select>
              </label>
              {upgrades[p.kpId] && upgrades[p.kpId] !== p.version && (
                <div className="my-3 space-y-2">
                  <label className="block text-xs">
                    Reason for policy upgrade
                    <input
                      className="mt-1 w-full rounded border border-line p-2"
                      value={reasons[p.kpId] ?? ""}
                      onChange={(event) =>
                        setReasons({ ...reasons, [p.kpId]: event.target.value })
                      }
                    />
                  </label>
                  <Button
                    size="sm"
                    disabled={!reasons[p.kpId]?.trim()}
                    onClick={() =>
                      onUpgrade(p.kpId, upgrades[p.kpId], reasons[p.kpId])
                    }
                  >
                    Upgrade pinned version
                  </Button>
                </div>
              )}
              <fieldset className="mt-3 space-y-2">
                <legend className="mb-2 text-xs text-ink-2">
                  Rules included in this Context
                </legend>
                {kp.rules.map((rule) => (
                  <label key={rule.id} className="block text-sm">
                    <input
                      className="mr-2"
                      type="checkbox"
                      checked={p.ruleIds.includes(rule.id)}
                      aria-label={`Include ${kp.name} rule ${rule.id}`}
                      onChange={(event) =>
                        updatePins(
                          pins.map((pin) =>
                            pin.kpId === p.kpId
                              ? {
                                  ...pin,
                                  ruleIds: event.target.checked
                                    ? [...pin.ruleIds, rule.id]
                                    : pin.ruleIds.filter(
                                        (id) => id !== rule.id,
                                      ),
                                }
                              : pin,
                          ),
                        )
                      }
                    />
                    Rule {rule.n}: {rule.then}
                  </label>
                ))}
              </fieldset>
              <Button
                className="mt-3"
                size="sm"
                onClick={() =>
                  updatePins(pins.filter((pin) => pin.kpId !== p.kpId))
                }
              >
                Remove Knowledge Product
              </Button>
            </details>
            {rules.length === 0 && (
              <p className="px-4 py-4 text-[13px] text-ink-2">
                The Knowledge agent is still choosing rules from this policy.
              </p>
            )}
            <ul className="divide-y divide-line">
              {rules.map((r) => {
                const key = `${p.kpId}:${r.id}`;
                const needsCheck =
                  r.compile !== "confirmed" && !confirmed.includes(key);
                return (
                  <li
                    key={r.id}
                    tabIndex={-1}
                    data-readiness-target={`rule:${p.kpId}:${r.id}`}
                    className="grid gap-3 px-4 py-4 sm:grid-cols-[80px_1fr_auto]"
                  >
                    <div className="flex items-start gap-2 sm:flex-col">
                      <span className="text-xs text-ink-2">Pinned</span>
                      <span className="text-xs text-ink-2">Rule {r.n}</span>
                    </div>
                    <div className="min-w-0 text-[13px]">
                      <p>
                        <span className="mr-2 text-[11px] font-semibold text-ink-2">
                          IF
                        </span>
                        {r.when}
                      </p>
                      <p className="mt-1">
                        <span className="mr-2 text-[11px] font-semibold text-ink-2">
                          THEN
                        </span>
                        {r.then}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {r.params.map((x) => (
                          <span
                            key={x.name}
                            className="rounded border border-line bg-surface px-1.5 py-0.5 text-xs text-ink-2"
                          >
                            {x.name} = {x.value}
                          </span>
                        ))}
                        <Badge tone="outline">
                          <FileText className="size-3" />
                          p.{r.page}
                        </Badge>
                      </div>
                      <EngineerOnly>
                        {r.cel && (
                          <p className="mt-2">
                            <Code>{r.cel}</Code>
                          </p>
                        )}
                      </EngineerOnly>
                      {needsCheck && r.compile === "check" && (
                        <p className="mt-2 rounded-md border border-warn/30 bg-warn-wash px-2.5 py-1.5 text-xs text-ink">
                          Please check: the source sentence says “accrues up to
                          60 days”, which could mean a cap on the balance or on
                          yearly accrual. The compiler used the balance cap.
                        </p>
                      )}
                    </div>
                    <div className="flex items-start">
                      {needsCheck ? (
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() => onConfirm(key)}
                        >
                          Confirm rule
                        </Button>
                      ) : (
                        <Badge tone="brand">Compiled and confirmed</Badge>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </Panel>
        );
      })}
    </div>
  );
}
