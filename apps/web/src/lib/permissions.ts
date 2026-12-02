export function canAccess(roles: string[], section: string) {
  if (roles.includes("admin")) return true;
  if (["admin", "settings"].includes(section)) return false;
  if (section === "audit") return roles.includes("domain_admin");
  if (["contexts", "knowledge", "data", "runs"].includes(section))
    return roles.some((r) =>
      [
        "owner",
        "context_owner",
        "reviewer",
        "data_owner",
        "policy_owner",
        "kp_owner",
        "domain_admin",
      ].includes(r),
    );
  return true;
}
