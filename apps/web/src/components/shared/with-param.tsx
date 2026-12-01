"use client";
import { useSearchParams } from "next/navigation";
import { ContextCatalog } from "@/components/context/catalog";
import { DataView } from "./data-view";
import { RunsView } from "./runs-view";
import { SettingsView } from "./settings-view";
import { AdminView } from "./admin-view";
export function ContextsRoute() {
  const params = useSearchParams();
  return <ContextCatalog state={params.get("state") ?? "live"} />;
}
export function DataRoute() {
  const params = useSearchParams();
  return <DataView tab={params.get("tab") ?? "products"} />;
}
export function RunsRoute() {
  const params = useSearchParams();
  return <RunsView initialOutcomeValue={params.get("outcome") ?? "all"} />;
}
export function SettingsRoute() {
  const params = useSearchParams();
  return <SettingsView tab={params.get("tab") ?? "defaults"} />;
}
export function AdminRoute() {
  const params = useSearchParams();
  return <AdminView tab={params.get("tab") ?? "health"} />;
}
