import Link from "next/link";
import { EmptyState } from "@/components/ui/status";
import { buttonClass } from "@/components/ui/button";

export default function LeadNotFound() {
  return <EmptyState title="Lead not found" body="It may have been removed, or it is not assigned to you." action={<Link href="/admin/leads" className={buttonClass({ variant: "outline" })}>Back to leads</Link>} />;
}
