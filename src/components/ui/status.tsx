import { cn } from "@/lib/utils";

const tones = {
  neutral: "bg-surface-2 text-text border-border",
  success: "bg-[#e6f2ec] text-success border-[#b9d8c7]",
  warning: "bg-[#fbf0d9] text-warning border-[#ebd59f]",
  danger: "bg-[#f8e4e4] text-danger border-[#e5b5b5]",
  info: "bg-[#e3edf6] text-info border-[#b5cde4]",
} as const;

export function Badge({ tone = "neutral", children }: { tone?: keyof typeof tones; children: React.ReactNode }) {
  return <span className={cn("inline-flex items-center border px-2 py-0.5 text-xs font-medium rounded-[2px]", tones[tone])}>{children}</span>;
}

export function EmptyState({ title, body, action }: { title: string; body?: string; action?: React.ReactNode }) {
  return (
    <div className="border border-dashed border-border-strong p-10 text-center">
      <p className="font-display text-2xl">{title}</p>
      {body && <p className="text-muted mt-2 max-w-md mx-auto">{body}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorState({ message = "Something went wrong. Please try again.", action }: { message?: string; action?: React.ReactNode }) {
  return (
    <div role="alert" className="border border-danger/40 bg-[#fbeeee] text-danger p-5">
      <p>{message}</p>
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function Notice({ tone = "info", children }: { tone?: "info" | "success" | "warning" | "danger"; children: React.ReactNode }) {
  return (
    <div role={tone === "danger" ? "alert" : "status"} className={cn("border p-3 text-sm", tones[tone])}>
      {children}
    </div>
  );
}
