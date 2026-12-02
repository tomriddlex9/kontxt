import type { SourceConnectionV2, SourceKindV2 } from "@/lib/contracts/models";
import type { Tone } from "@/components/ui/badge";

// Exhaustiveness ties presentation labels to the canonical generated enum.
export const sourceKindLabels: Record<SourceKindV2, string> = {
  upload: "File upload (CSV, XLSX, JSON/JSONL, Parquet)",
  postgres: "PostgreSQL",
  mysql: "MySQL",
  sqlserver: "SQL Server",
  databricks: "Databricks",
  snowflake: "Snowflake",
  bigquery: "BigQuery",
  s3: "Amazon S3",
  azure_blob: "Azure Blob Storage",
  adls_gen2: "Azure Data Lake Storage Gen2",
  gcs: "Google Cloud Storage",
  rest: "REST API",
  odata: "OData",
};
export const sourceKinds = Object.keys(sourceKindLabels) as SourceKindV2[];
export const sourceStatusLabels: Record<SourceConnectionV2["status"], string> =
  {
    unconfigured: "Not configured",
    unverified: "Not verified",
    ready: "Ready",
    disabled: "Disabled",
    error: "Needs attention",
  };
export const sourceStatusTones: Record<SourceConnectionV2["status"], Tone> = {
  unconfigured: "warn",
  unverified: "warn",
  ready: "brand",
  disabled: "neutral",
  error: "bad",
};
