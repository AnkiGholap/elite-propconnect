import { useId } from "react";
import { cn } from "@/lib/utils";

type Common = { label: string; error?: string; hint?: string; className?: string };

const base =
  "w-full min-h-11 px-3 bg-surface border border-border-strong rounded-[var(--radius)] text-[15px] placeholder:text-muted/70 aria-[invalid=true]:border-danger";

export function Field({ label, error, hint, className, ...props }: Common & React.InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <div className={cn("space-y-1.5", className)}>
      <label htmlFor={id} className="text-sm font-medium">
        {label}
        {props.required && <span aria-hidden className="text-danger"> *</span>}
      </label>
      <input id={id} aria-invalid={!!error} aria-describedby={error ? `${id}-e` : hint ? `${id}-h` : undefined} className={base} {...props} />
      {hint && !error && <p id={`${id}-h`} className="text-xs text-muted">{hint}</p>}
      {error && <p id={`${id}-e`} role="alert" className="text-xs text-danger">{error}</p>}
    </div>
  );
}

export function SelectField({ label, error, hint, className, children, ...props }: Common & React.SelectHTMLAttributes<HTMLSelectElement>) {
  const id = useId();
  return (
    <div className={cn("space-y-1.5", className)}>
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      <select id={id} aria-invalid={!!error} className={base} {...props}>{children}</select>
      {hint && !error && <p className="text-xs text-muted">{hint}</p>}
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
    </div>
  );
}

export function TextArea({ label, error, hint, className, ...props }: Common & React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId();
  return (
    <div className={cn("space-y-1.5", className)}>
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      <textarea id={id} aria-invalid={!!error} className={cn(base, "py-2 min-h-24")} {...props} />
      {hint && !error && <p className="text-xs text-muted">{hint}</p>}
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
    </div>
  );
}
