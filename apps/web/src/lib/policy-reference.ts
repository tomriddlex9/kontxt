import type { Kp } from "@/lib/contracts/models";
export type PolicyName = Pick<Kp, "id" | "name">;
/** Explicit package versions win; legacy id@version is recognized only against a known KP identity. */
export function policyReference(
  kp: string,
  version: string | undefined,
  known: PolicyName[] = [],
) {
  const direct = known.find((item) => item.id === kp || item.name === kp);
  const split = kp.lastIndexOf("@");
  const legacy =
    split > 0
      ? known.find((item) => item.id === kp.slice(0, split))
      : undefined;
  const legacyVersion =
    legacy && /^\d+(?:\.\d+){1,2}$/.test(kp.slice(split + 1))
      ? kp.slice(split + 1)
      : undefined;
  const id =
    direct?.id ??
    legacy?.id ??
    (/^kp_[a-zA-Z0-9_-]+$/.test(kp) ? kp : undefined);
  return {
    id,
    name: direct?.name ?? legacy?.name ?? (id ? "Recorded policy" : kp),
    version: version ?? legacyVersion,
  };
}
