# Application image vulnerability checks

Run after building the final application images:

```sh
node tools/dev/image-scan.mjs --prepare
node tools/dev/image-scan.mjs
# Or select exact local tags/IDs explicitly:
node tools/dev/image-scan.mjs context-studio-web:latest context-studio-studio:latest context-studio-orchestrator:latest
```

Requires Node, Docker and `tar`. `--prepare` downloads only the scanner and database; it does not scan application images. The helper freezes local image IDs before scanning and never pulls application targets from a registry. It records the image ID and verifies the saved archive's config digest against the scanner's image config ID. Docker 29 OCI manifest IDs and config IDs legitimately differ.

The scanner is official Trivy 0.77.0, pinned to the multi-platform image digest in the script. Its container receives only a read-only saved image archive, private report directory, and vulnerability cache. It runs with a read-only root filesystem, dropped capabilities and no new privileges; it receives no Docker socket, repository, credentials, keys, runtime volumes or `.env`. Private raw reports and summaries are written beneath `.local/security/image-scans/` and are ignored by Git. Temporary archives are deleted after every target. Reports contain image metadata, so share only reviewed aggregate results.

The CI container job builds application images, runs the source scan with local/generated secret paths excluded, then invokes this image scan helper. The Trivy action is pinned to verified v0.36.0 commit `ed142fd0673e97e23eac54620cfb913e5ce36c25`, with explicit CLI 0.77.0. Aqua's [supply-chain advisory](https://github.com/aquasecurity/trivy/security/advisories/GHSA-69fq-xp46-6x23) covers the older action reference previously used by this repository.

## Gate and retained risks

The reviewed policy is `image-scan-policy.json`. Raw JSON retains **all HIGH/CRITICAL findings**, including vendor-unfixed findings. The helper exits 1 for fixable, untriaged HIGH/CRITICAL findings and 2 for incomplete/failed scans or changed triage evidence. It scans all selected targets even when one fails. It does not use a global CVE ignore or `--ignore-unfixed` scanner filter.

A successful patch-availability gate is **not** a clean production security report. Vendor-unfixed HIGH/CRITICAL findings remain a production limitation requiring a deployment-specific security decision, vendor updates and rescanning. No new production deployment is authorized by this local gate.

One narrowly reviewed source finding is preserved: `CVE-2026-18140` / `aws-smithy-json@0.62.3` in the nested `temporalio/bridge/sdk-core/Cargo.lock` bundled with Temporal Python 1.37.0. The Python extension actually builds from `temporalio/bridge/Cargo.toml` and the root bridge lockfile, which contains no `aws-smithy-json` package. The nested workspace lockfile is independent source evidence. Both files remain in the runtime image.

The Studio build asserts the exact reviewed Temporal version, actual bridge lock hash, and package absence. During each matching image scan, a separate nonnetworked, read-only application-container probe verifies the exact Temporal version, root bridge lock SHA256, nested source lock SHA256, and package absence. The gate requires exact CVE, package, installed version, path, image name and proof matching. Changing any reviewed version/path/hash fails closed or leaves the finding untriaged. The raw finding and proof stay in the report summary. The policy records the hashes and authoritative sources:

- [Temporal Python 1.37.0 build manifest](https://github.com/temporalio/sdk-python/blob/1.37.0/pyproject.toml#L243-L248).
- [Actual bridge build lockfile](https://github.com/temporalio/sdk-python/blob/1.37.0/temporalio/bridge/Cargo.lock).
- [Cargo workspace lockfile semantics](https://doc.rust-lang.org/cargo/reference/workspaces.html).
- [AWS advisory and affected generated-server scope](https://aws.amazon.com/security/security-bulletins/2026-067-aws/).

Reassess this policy before updating the Temporal wheel or build graph. Do not delete source lockfiles or change scanner findings to make the gate pass.

## Verified local snapshot — 2026-12-02

Trivy 0.77.0, current downloaded vulnerability database, final hardened Linux ARM64 images:

| Image        | HIGH occurrences | CRITICAL | Fixable, untriaged | Vendor-unfixed | Reviewed source findings |
| ------------ | ---------------: | -------: | -----------------: | -------------: | -----------------------: |
| Web          |                0 |        0 |                  0 |              0 |                        0 |
| Orchestrator |                0 |        0 |                  0 |              0 |                        0 |
| Studio       |               54 |        0 |                  0 |             53 |                        1 |

Final complete-scaffold image IDs: web `sha256:e11db238288c1423556c3584fc3e3f1df520587ed6afc5c0932b79b7ed090a35`, Studio `sha256:c2c7314134bcd6125d540d55e5d244c78e53d376c2e91161a8230abb1ed1093a`, orchestrator `sha256:7ebe89838add792a427fd031fbb231fb5d923749021ebd609c9f613e01b908e6`. Evidence: private runs `2026-12-02T03-38-13.222Z` (web), `2026-12-02T03-10-36.574Z` (Studio) and `2026-12-02T03-22-26.642Z` (orchestrator). Counts are package occurrences, not unique CVEs, and can change with database updates. CI scans its own built architecture independently. These images include the full UI catalogue, typed Studio with request quotas/body limits and the quota-protected standard-library HTTP/2 runtime. Container bootstrap/four outcomes/saved packages, four production browser scenarios and Linux Temporal worker startup pass.

Web initially had 12 HIGH and 1 CRITICAL occurrence. Runtime Alpine package upgrades fixed the OS findings; removal of unused bundled npm/Corepack/Yarn tooling removed the actual vulnerable tooling from the runtime filesystem. Build-stage package managers remain available. Studio's available Debian upgrades fixed `libzstd1` (`CVE-2026-124851`), reducing its raw count from 55 to 54. No SDK source files were removed. Comparing official Python 3.12 slim Bookworm yielded 100 HIGH and 2 CRITICAL occurrences, so the matching Debian 13 build/runtime bases were retained.

Studio's 53 remaining vendor-unfixed OS occurrences cover 13 CVEs:

| Package family                               | CVEs                                                           | Reported status         |
| -------------------------------------------- | -------------------------------------------------------------- | ----------------------- |
| util-linux and related libraries/login/mount | CVE-2026-76642, CVE-2026-78408, CVE-2026-78409, CVE-2026-78410 | affected; no listed fix |
| libacl1                                      | CVE-2026-54369                                                 | affected; no listed fix |
| ncurses                                      | CVE-2025-69720                                                 | affected; no listed fix |
| SQLite                                       | CVE-2026-119373, CVE-2026-119374, CVE-2026-119379              | affected; no listed fix |
| OpenSSL                                      | CVE-2026-107494, CVE-2026-124709                               | fix_deferred            |
| systemd/udev libraries                       | CVE-2026-16742                                                 | affected; no listed fix |
| perl-base                                    | CVE-2026-9538                                                  | fix_deferred            |

These are scanner/vendor statuses, not a claim that every listed code path is reachable in Studio. This review does not dismiss the unfixed findings. Apply vendor patches when available and rerun the final images before any production release.
