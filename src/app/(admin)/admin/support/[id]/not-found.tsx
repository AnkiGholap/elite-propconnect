import Link from "next/link";
import { EmptyState } from "@/components/ui/status";
import { buttonClass } from "@/components/ui/button";

export default function TicketNotFound() {
  return <EmptyState title="Ticket not found" action={<Link href="/admin/support" className={buttonClass({ variant: "outline" })}>Back to support</Link>} />;
}
