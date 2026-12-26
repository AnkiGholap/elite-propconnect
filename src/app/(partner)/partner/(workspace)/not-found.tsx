import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/status";

export default function NotFound() {
  return <EmptyState title="Not found" body="This item does not exist or is not available to your account." action={<Link href="/partner" className={buttonClass({ variant: "outline" })}>Back to dashboard</Link>} />;
}
