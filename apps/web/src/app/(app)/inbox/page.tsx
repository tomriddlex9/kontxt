import type { Metadata } from "next";
import { InboxView } from "@/components/shared/inbox-view";

export const metadata: Metadata = { title: "Inbox" };
export default function InboxPage() {
  return <InboxView />;
}
