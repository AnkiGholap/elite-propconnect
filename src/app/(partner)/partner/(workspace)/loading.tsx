import { ListSkeleton } from "@/components/partner/ui";

export default function Loading() {
  return (
    <div>
      <div className="mb-8 h-12 w-64 animate-pulse bg-surface-2" />
      <ListSkeleton rows={5} />
    </div>
  );
}
