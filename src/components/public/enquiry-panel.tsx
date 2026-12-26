"use client";

import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EnquiryForm } from "@/components/public/enquiry-form";
import { cn } from "@/lib/utils";

type Props = { projectSlug: string; projectName: string; priceLine: string };

export function EnquiryPanel({ projectSlug, projectName, priceLine }: Props) {
  const [mode, setMode] = useState<"enquiry" | "visit">("enquiry");
  const [open, setOpen] = useState<null | "enquiry" | "visit">(null);

  return (
    <>
      <aside id="enquire" aria-label="Enquire about this project" className="hidden border border-border-strong bg-surface p-5 lg:sticky lg:top-4 lg:block">
        <p className="font-display text-2xl">{projectName}</p>
        <p className="mb-4 text-sm font-medium text-burgundy">{priceLine}</p>
        <div role="group" aria-label="Request type" className="mb-4 grid grid-cols-2 border border-border-strong">
          {(["enquiry", "visit"] as const).map((m) => (
            <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)} className={cn("min-h-11 text-sm font-medium", mode === m ? "bg-burgundy text-white" : "hover:bg-surface-2")}>
              {m === "enquiry" ? "Enquire" : "Book a visit"}
            </button>
          ))}
        </div>
        <EnquiryForm key={mode} mode={mode} projectSlug={projectSlug} projectName={projectName} />
      </aside>

      <div className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-2 gap-2 border-t border-border-strong bg-bg p-3 lg:hidden">
        <Button variant="outline" onClick={() => setOpen("visit")}>Book a visit</Button>
        <Button onClick={() => setOpen("enquiry")}>Enquire</Button>
      </div>

      <Dialog.Root open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-charcoal/50" />
          <Dialog.Content className="fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] overflow-y-auto border-t border-border-strong bg-bg p-4" aria-describedby={undefined}>
            <div className="mb-3 flex items-center justify-between">
              <Dialog.Title className="font-display text-2xl">{open === "visit" ? "Book a site visit" : "Enquire"}</Dialog.Title>
              <Dialog.Close className="inline-flex min-h-11 min-w-11 items-center justify-center" aria-label="Close">
                <X aria-hidden />
              </Dialog.Close>
            </div>
            {open && <EnquiryForm mode={open} projectSlug={projectSlug} projectName={projectName} />}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
