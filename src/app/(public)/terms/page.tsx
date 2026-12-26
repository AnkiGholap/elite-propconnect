import type { Metadata } from "next";
import { LegalPage, LegalSection } from "@/components/public/legal-page";

export const metadata: Metadata = { title: "Terms of use", description: "Terms for using the ElitePropConnect website.", alternates: { canonical: "/terms" } };

export default function TermsPage() {
  return (
    <LegalPage title="Terms of use" intro="Please read these terms before relying on information shown on this site.">
      <LegalSection title="Information on this site">
        <p>Project details, prices, availability, possession dates and amenities are supplied by builders and may change without notice. Prices are indicative and exclusive of taxes and other charges unless stated. Images may be illustrations or architect renders and are labelled accordingly where known.</p>
      </LegalSection>
      <LegalSection title="No offer">
        <p>Nothing on this site is an offer or a contract of sale. Confirm all details, approvals and RERA registration directly with the builder and on the relevant state RERA portal before making any payment.</p>
      </LegalSection>
      <LegalSection title="Acceptable use">
        <p>Do not submit false information, attempt to disrupt the site, or collect data from it by automated means beyond what our robots rules allow.</p>
      </LegalSection>
      <LegalSection title="Liability, governing law and jurisdiction">
        <p>Provisions on limitation of liability, governing law and dispute resolution are to be drafted by qualified counsel and added here before launch.</p>
      </LegalSection>
    </LegalPage>
  );
}
