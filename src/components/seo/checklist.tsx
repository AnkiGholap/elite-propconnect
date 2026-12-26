import { Badge } from "@/components/ui/status";
import type { CheckItem } from "@/features/seo/checks";

const TONE = { pass: "success", warn: "warning", fail: "danger" } as const;
const LABEL = { pass: "Pass", warn: "Review", fail: "Fix" } as const;

export function Checklist({ items }: { items: CheckItem[] }) {
  return (
    <ul className="divide-y divide-border border border-border bg-surface">
      {items.map((i) => (
        <li key={i.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-3 text-sm">
          <div>
            <p className="font-medium">{i.label}</p>
            <p className="text-muted">{i.detail}</p>
          </div>
          <Badge tone={TONE[i.status]}>{LABEL[i.status]}</Badge>
        </li>
      ))}
    </ul>
  );
}
