import { Skeleton } from "@/components/admin/page";

export default function MarketingLoading() {
  return (
    <div role="status" aria-label="Loading" className="space-y-4">
      <Skeleton className="h-4 w-48" />
      <Skeleton className="h-10 w-72" />
      <Skeleton className="h-64 w-full" />
      <span className="sr-only">Loading…</span>
    </div>
  );
}
