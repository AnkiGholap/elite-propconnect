import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, LegalSection } from "@/components/public/legal-page";

export const metadata: Metadata = { title: "Grievance redressal", description: "How to raise a complaint about content or conduct on ElitePropConnect.", alternates: { canonical: "/grievance" } };

export default function GrievancePage() {
  return (
    <LegalPage title="Grievance redressal" intro="How to raise a concern about a listing, your data or how you were contacted.">
      <LegalSection title="How to raise a concern">
        <p>Use the <Link href="/contact" className="underline">contact page</Link> and choose the subject that fits. Include the project name or page address and what you want corrected.</p>
      </LegalSection>
      <LegalSection title="Grievance officer">
        <p>The name, designation, postal address and response timelines of the designated grievance officer are to be supplied by the owner and confirmed by counsel before launch. They are intentionally not stated here yet.</p>
      </LegalSection>
      <LegalSection title="RERA complaints">
        <p>Complaints about a registered project can also be raised with the state RERA authority named on the project page.</p>
      </LegalSection>
    </LegalPage>
  );
}
