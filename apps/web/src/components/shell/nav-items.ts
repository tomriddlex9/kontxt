import {
  BookOpen,
  Database,
  History,
  Inbox,
  MessageSquareText,
  Settings,
  ShieldCheck,
  ScrollText,
  Workflow,
} from "lucide-react";

export const platformNav = [
  { href: "/ask", label: "Ask", icon: MessageSquareText },
  { href: "/contexts", label: "Contexts", icon: Workflow },
  { href: "/inbox", label: "Inbox", icon: Inbox, badge: "inbox" as const },
  { href: "/knowledge", label: "Knowledge", icon: BookOpen },
  { href: "/data", label: "Data & glossary", icon: Database },
  { href: "/runs", label: "Run history", icon: History },
];

export const adminNav = [
  { href: "/settings", label: "Configuration", icon: Settings },
  { href: "/admin", label: "Admin", icon: ShieldCheck },
  { href: "/audit", label: "Access & audit", icon: ScrollText },
];
