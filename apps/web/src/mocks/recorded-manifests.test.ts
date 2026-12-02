// @vitest-environment node
import { createHash, generateKeyPairSync, verify } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupServer } from "msw/node";
import {
  ContextDetailSchema,
  ContextSchema,
  KpSchema,
  ManifestSchema,
} from "@/lib/contracts/schemas";
import type { Manifest } from "@/lib/contracts/models";
import asset from "./fixtures/recorded-manifests.json";
import seed from "./fixtures/demo.json";
import { fixtureServiceHandlers } from "./fixture-service";
import { recordedManifest } from "./recorded-manifests";

const root = resolve(import.meta.dirname, "../../../..");
const server = setupServer(...fixtureServiceHandlers);
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterAll(() => server.close());

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object")
    return `{${Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, child]) => `${JSON.stringify(key)}:${canonical(child)}`)
      .join(",")}}`;
  return JSON.stringify(value) ?? "null";
}
const digest = (value: unknown) =>
  `sha256:${createHash("sha256").update(canonical(value)).digest("hex")}`;

function signatureValid(
  manifest: Manifest,
  key: Parameters<typeof verify>[2] = asset.publicKey,
): boolean {
  const { signature, manifest_hash, ...body } = manifest;
  if (digest(body) !== manifest_hash) return false;
  const [header, claims, signatureBytes] = signature.split(".");
  if (!header || !claims || !signatureBytes) return false;
  const decoded = JSON.parse(Buffer.from(claims, "base64url").toString());
  return (
    canonical(decoded) ===
      canonical({
        context_id: manifest.context_id,
        version: manifest.version,
        manifest_hash,
      }) &&
    verify(
      null,
      Buffer.from(`${header}.${claims}`),
      key,
      Buffer.from(signatureBytes, "base64url"),
    )
  );
}

async function login(email = "owner@context.local") {
  const response = await fetch("http://fixture.internal/v1/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password: "fixture-password" }),
  });
  expect(response.status).toBe(200);
  const result = await response.json();
  return {
    authorization: `Bearer ${result.session_token}`,
    "content-type": "application/json",
  };
}

describe("recorded synthetic Manifest integrity", () => {
  it("verifies real Ed25519 signatures, canonical hashes and exact public source provenance", () => {
    expect(asset.fixtureOnly).toBe(true);
    expect(asset.approvalEvidence).toBe(false);
    expect(asset.accessGrantEvidence).toBe(false);
    expect(asset.publicKey).toContain("BEGIN PUBLIC KEY");
    expect(JSON.stringify(asset)).not.toContain("PRIVATE KEY");
    for (const entry of [
      ...Object.values(asset.provenance),
      ...asset.records.map((record) => record.source),
    ]) {
      expect(
        `sha256:${createHash("sha256")
          .update(readFileSync(resolve(root, entry.path)))
          .digest("hex")}`,
      ).toBe(entry.sha256);
    }
    const policies = [...seed.kps, ...seed.kpVersions].map((policy) =>
      KpSchema.parse(policy),
    );
    for (const record of asset.records) {
      const manifest = ManifestSchema.parse(record.manifest);
      const snapshot = ContextSchema.parse(record.contextSnapshot);
      expect(snapshot).toEqual(
        seed.contexts.find((context) => context.id === manifest.context_id),
      );
      expect(record.snapshotHash).toBe(digest(snapshot));
      expect(manifest.version).toBe(snapshot.liveVersion);
      expect(manifest.governance.callers).toEqual(snapshot.callers);
      expect(manifest.governance.review_by).toBe(snapshot.reviewBy);
      expect(manifest.governance.access).toBeUndefined();
      expect(signatureValid(manifest)).toBe(true);
      const header = JSON.parse(
        Buffer.from(manifest.signature.split(".")[0], "base64url").toString(),
      );
      expect(header).toEqual({ alg: "EdDSA", kid: asset.keyId, typ: "JWT" });
      for (const pin of manifest.knowledge_pins ?? []) {
        const policy = policies.find(
          (policy) =>
            policy.id === pin.kp_id && policy.version === pin.kp_version,
        );
        expect(policy).toBeDefined();
        expect(pin.payload_hash).toBe(digest(policy));
      }
      for (const rule of manifest.rules) {
        const policy = policies.find(
          (policy) =>
            policy.id === rule.kp && policy.version === rule.kp_version,
        )!;
        const original = policy.rules.find(
          (source) => source.id === rule.source_rule_id,
        )!;
        expect(original).toBeDefined();
        expect(rule.text).toBe(original.then);
        expect(rule.page).toBe(original.page);
      }
    }
  });

  it("rejects content tampering and independent runtime trust keys even with the runtime key id", () => {
    const { publicKey: unrelatedRuntimeKey } = generateKeyPairSync("ed25519");
    for (const record of asset.records) {
      const manifest = ManifestSchema.parse(record.manifest);
      expect(
        signatureValid({ ...manifest, name: "Tampered synthetic content" }),
      ).toBe(false);
      const probe = { ...manifest, signature: record.signatureWithRuntimeKid };
      expect(
        JSON.parse(
          Buffer.from(probe.signature.split(".")[0], "base64url").toString(),
        ).kid,
      ).toBe("local-manifest");
      expect(signatureValid(probe)).toBe(true);
      expect(signatureValid(probe, unrelatedRuntimeKey)).toBe(false);
    }
  });

  it("serves exact published versions without inventing tests or approvals and denies draft/unknown/asker reads", async () => {
    const headers = await login();
    for (const record of asset.records) {
      const contextId = record.manifest.context_id;
      const detail = ContextDetailSchema.parse(
        await (
          await fetch(`http://fixture.internal/v1/contexts/${contextId}`, {
            headers,
          })
        ).json(),
      );
      const response = await fetch(
        `http://fixture.internal/v1/contexts/${contextId}/versions/${record.manifest.version}/manifest`,
        { headers },
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual(record.manifest);
      const after = await (
        await fetch(`http://fixture.internal/v1/contexts/${contextId}`, {
          headers,
        })
      ).json();
      expect(after).toEqual(detail);
      expect(
        recordedManifest({ ...detail, state: "draft" }, detail.version),
      ).toBeNull();
      expect(
        recordedManifest(
          { ...detail, name: "Changed authored snapshot" },
          detail.version,
        ),
      ).toBeNull();
      expect(recordedManifest(detail, "unknown-version")).toBeNull();
      expect(
        (
          await fetch(
            `http://fixture.internal/v1/contexts/${contextId}/versions/unknown-version/manifest`,
            { headers },
          )
        ).status,
      ).toBe(404);
      const asker = await login("priya@context.local");
      expect(
        (
          await fetch(
            `http://fixture.internal/v1/contexts/${contextId}/versions/${record.manifest.version}/manifest`,
            { headers: asker },
          )
        ).status,
      ).toBe(403);
    }
    expect(
      (
        await fetch(
          "http://fixture.internal/v1/contexts/ctx_welfare/versions/0.3.0/manifest",
          { headers },
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await fetch(
          "http://fixture.internal/v1/contexts/ctx_missing/versions/1.0.0/manifest",
          { headers },
        )
      ).status,
    ).toBe(404);
  });
});
