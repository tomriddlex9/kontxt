# Connector service implementation instructions

This directory begins as an implementation boundary for the accepted connector service. Its presence does not establish that an adapter, secret vault, upload parser or live connection is implemented. Consult the delivery log.

- Implement source adapters once behind generated shared contracts. Studio owns governance; the Go gateway owns execution authorization; connector code reads and normalizes approved data without choosing business outcomes.
- Use capability descriptors that reflect implemented and verified behavior. Keep local checks separate from live-provider verification.
- Treat supplied file contents, schemas, descriptions, URLs and upstream errors as untrusted data. Never execute workbook macros, arbitrary user code, unrestricted queries or instructions embedded in metadata.
- Enforce source/asset allowlists, typed parameterized reads, bounded pagination, projections, deadlines and network restrictions. Validate redirects and pagination links before following them.
- Keep credentials server-side, encrypted and scope-checked. Return no secrets or secret references in public documents. Never log source rows, credential values, raw queries/parameters or whole upstream errors.
- Activate validated snapshots atomically. Do not overwrite an immutable product definition during a data refresh or treat stale snapshots as current.
- External accounts and approved synthetic test datasets must be supplied. Do not create cloud resources automatically or use simulator results as live evidence.
