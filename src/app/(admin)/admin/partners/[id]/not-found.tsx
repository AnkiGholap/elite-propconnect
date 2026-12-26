import Link from "next/link";
import { EmptyState } from "@/components/ui/status";
import { buttonClass } from "@/components/ui/button";

export default function PartnerNotFound() {
  return <EmptyState title="Partner not found" action={<Link href="/admin/partners" className={buttonClass({ variant: "outline" })}>Back to partners</Link>} />;
}
