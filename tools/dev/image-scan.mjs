// Official Trivy 0.77.0, pinned to the registry's multi-platform manifest digest.
// Sources: https://trivy.dev/docs/latest/getting-started/installation/
//          https://trivy.dev/docs/latest/target/container_image/
// Scanner receives a saved image archive; it never receives a Docker socket,
// registry credentials, repository, .env, key directory, or runtime volumes.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const scanner = "aquasec/trivy:0.77.0@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36";
const policy=JSON.parse(readFileSync(new URL("./image-scan-policy.json",import.meta.url),"utf8"));
const args = process.argv.slice(2);
if (args.includes("--help")) {
  console.log("Usage: node tools/dev/image-scan.mjs [--prepare | IMAGE ...]\nDefaults: context-studio-web, context-studio-studio, context-studio-orchestrator\n--prepare downloads only the pinned scanner and vulnerability database.\nScans all selected locally built images. Fixable HIGH/CRITICAL findings exit 1; scan failures exit 2. All unfixed findings remain reported.\nPrivate JSON reports: .local/security/image-scans/<timestamp>/");
  process.exit(0);
}
if (args.some((arg) => arg.startsWith("-") && arg !== "--prepare") || (args.includes("--prepare") && args.length !== 1)) {
  console.error("Use --help for supported arguments.");
  process.exit(2);
}
const privateDir = resolve(root, ".local/security");
const cache = join(privateDir, "trivy-cache");
mkdirSync(cache, { recursive: true, mode: 0o700 });
chmodSync(privateDir, 0o700);
chmodSync(cache, 0o700);
const uid = process.getuid?.();
const gid = process.getgid?.();
const container = ["run", "--rm", "--read-only", "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--tmpfs", "/tmp:rw,nosuid,nodev,size=512m", "--env", "HOME=/tmp"];
if (uid !== undefined && gid !== undefined) container.push("--user", `${uid}:${gid}`);
container.push("--mount", `type=bind,source=${cache},target=/cache`);
function docker(command, capture = false) {
  const result = spawnSync("docker", command, { cwd: root, encoding: "utf8", stdio: capture ? "pipe" : "inherit", maxBuffer: 32 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.signal) throw new Error(`Docker interrupted by ${result.signal}`);
  return result;
}
function requireDocker(command, capture = false) {
  const result = docker(command, capture);
  if (result.status !== 0) throw new Error(`Docker ${command[0]} failed (exit ${result.status})${capture ? `: ${result.stderr.trim()}` : ""}`);
  return result.stdout;
}
try {
  requireDocker(["info", "--format", "{{.ServerVersion}}"], true);
  if (args[0] === "--prepare") {
    requireDocker(["pull", scanner]);
    requireDocker([...container, scanner, "image", "--cache-dir", "/cache", "--download-db-only", "--timeout", "15m", "--no-progress"]);
    console.log("Prepared pinned Trivy 0.77.0 and vulnerability database; no application images scanned.");
  } else {
    const names = args.length ? args : ["context-studio-web", "context-studio-studio", "context-studio-orchestrator"];
    // Freeze image IDs before scanning; a later mutable tag update cannot change
    // the artifact scanned or the provenance retained in the result summary.
    const images = names.map((name) => {
      const [image] = JSON.parse(requireDocker(["image", "inspect", name], true));
      if (!/^sha256:[a-f0-9]{64}$/.test(image.Id)) throw new Error(`Invalid local image identity: ${name}`);
      return { name, id: image.Id, created: image.Created };
    });
    const output = join(privateDir, "image-scans", new Date().toISOString().replaceAll(":", "-"));
    mkdirSync(output, { recursive: true, mode: 0o700 });
    const summary = { scanner, scanned_at: new Date().toISOString(), severity: ["HIGH", "CRITICAL"], gate:policy.gate,unfixed_policy:policy.unfixed_policy, images: [] };
    let failed = false;
    let findings = false;
    for (const [index, image] of images.entries()) {
      const temporary = mkdtempSync(join(output, "archive-"));
      const label = `${index + 1}-${image.name.replace(/[^a-zA-Z0-9_.-]/g, "_")}`;
      const report = `${label}.json`;
      try {
        requireDocker(["image", "save", "--output", join(temporary, "image.tar"), image.id]);
        const archive=join(temporary,"image.tar");
        chmodSync(archive, 0o600);
        const manifest=spawnSync("tar",["-xOf",archive,"manifest.json"],{encoding:"utf8",maxBuffer:8*1024*1024});
        if(manifest.status!==0) throw new Error("Cannot read saved Docker archive manifest");
        const entries=JSON.parse(manifest.stdout);
        if(!Array.isArray(entries)||entries.length!==1||! /^(?:blobs\/sha256\/)?[a-f0-9]{64}(?:\.json)?$/.test(entries[0].Config)) throw new Error("Expected one saved image config digest");
        const config=spawnSync("tar",["-xOf",archive,entries[0].Config],{maxBuffer:8*1024*1024});
        if(config.status!==0) throw new Error("Cannot read saved image config");
        image.config_id="sha256:"+createHash("sha256").update(config.stdout).digest("hex");
        if(!entries[0].Config.includes(image.config_id.slice(7))) throw new Error("Saved image config digest verification failed");
        const result = docker([...container, "--mount", `type=bind,source=${temporary},target=/images,readonly`, "--mount", `type=bind,source=${output},target=/reports`, scanner, "image", "--input", "/images/image.tar", "--cache-dir", "/cache", "--scanners", "vuln", "--severity", "HIGH,CRITICAL", "--exit-code", "1", "--format", "json", "--output", `/reports/${report}`, "--timeout", "15m", "--no-progress"]);
        const reportPath = join(output, report);
        const raw = JSON.parse(readFileSync(reportPath, "utf8"));
        chmodSync(reportPath, 0o600);
        if (raw.SchemaVersion !== 2 || !Array.isArray(raw.Results)) throw new Error("Scanner returned an incomplete report");
        if (raw.Metadata?.ImageID !== image.config_id) throw new Error("Scanner image identity does not match the saved artifact");
        const vulnerabilities = raw.Results.flatMap((r) => (r.Vulnerabilities ?? []).filter((v) => ["HIGH", "CRITICAL"].includes(v.Severity)).map(v=>({...v,ScanTarget:r.Target})));
        const counts = { HIGH: vulnerabilities.filter((v) => v.Severity === "HIGH").length, CRITICAL: vulnerabilities.filter((v) => v.Severity === "CRITICAL").length };
        if (result.status !== (vulnerabilities.length ? 1 : 0)) throw new Error(`Scanner failed unexpectedly (exit ${result.status})`);
        const triaged=[];
        for (const exception of policy.reviewed_nonruntime_sources) {
          const matches=vulnerabilities.filter(v=>image.name.replace(/:latest$/,"" )===exception.image&&v.VulnerabilityID===exception.vulnerability_id&&v.PkgName===exception.package&&v.InstalledVersion===exception.installed_version&&(v.PkgPath??v.ScanTarget)===exception.package_path);
          if(!matches.length)continue;
          const probeCode="import importlib.metadata as m,pathlib,hashlib,tomllib,json; d=m.distribution('temporalio'); b=pathlib.Path(d.locate_file('temporalio/bridge')); lock=(b/'Cargo.lock').read_bytes(); print(json.dumps({'temporal_version':d.version,'bridge_lock_sha256':hashlib.sha256(lock).hexdigest(),'source_lock_sha256':hashlib.sha256((b/'sdk-core/Cargo.lock').read_bytes()).hexdigest(),'bridge_contains_smithy':any(p['name']=='aws-smithy-json' for p in tomllib.loads(lock.decode())['package'])}))";
          const proof=JSON.parse(requireDocker(["run","--rm","--network","none","--read-only","--cap-drop","ALL","--security-opt","no-new-privileges","--entrypoint","/opt/venv/bin/python",image.id,"-c",probeCode],true));
          if(proof.temporal_version!==exception.temporal_version||proof.bridge_lock_sha256!==exception.bridge_lock_sha256||proof.source_lock_sha256!==exception.source_lock_sha256||proof.bridge_contains_smithy!==false)throw new Error("Reviewed nonruntime source evidence changed; manual security review required");
          triaged.push({policy_id:exception.id,vulnerability_id:exception.vulnerability_id,package:exception.package,path:exception.package_path,reason:exception.reason,proof});
        }
        const accepted=(v)=>triaged.some(t=>t.vulnerability_id===v.VulnerabilityID&&t.package===v.PkgName&&t.path===(v.PkgPath??v.ScanTarget));
        const fixable=vulnerabilities.filter(v=>v.FixedVersion&&!accepted(v));
        const unfixed=vulnerabilities.filter(v=>!v.FixedVersion);
        findings ||= fixable.length>0;
        summary.images.push({ ...image, report, status:fixable.length?"fixable_findings":vulnerabilities.length?"reported_risks":"passed", counts, fixable_high_critical:fixable.length,unfixed_high_critical:unfixed.length,reviewed_nonruntime_sources:triaged, vulnerability_ids: [...new Set(vulnerabilities.map((v) => v.VulnerabilityID))].sort() });
        console.log(`${image.name} ${image.id}: HIGH=${counts.HIGH} CRITICAL=${counts.CRITICAL} FIXABLE=${fixable.length} UNFIXED=${unfixed.length} REVIEWED_NONRUNTIME=${triaged.length}`);
      } catch (error) {
        failed = true;
        summary.images.push({ ...image, status: "scan_failed", error: error.message });
        console.error(`${image.name}: scan failed: ${error.message}`);
      } finally {
        rmSync(temporary, { recursive: true, force: true });
      }
    }
    writeFileSync(join(output, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`, { mode: 0o600 });
    console.log(`Private image reports: ${output}`);
    process.exitCode = failed ? 2 : findings ? 1 : 0;
  }
} catch (error) {
  console.error(`Image scan could not complete: ${error.message}`);
  process.exitCode = 2;
}
