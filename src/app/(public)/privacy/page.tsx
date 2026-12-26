import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, LegalSection } from "@/components/public/legal-page";

export const metadata: Metadata = { title: "Privacy notice", description: "How ElitePropConnect handles personal data submitted through its website.", alternates: { canonical: "/privacy" } };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy notice" intro="What we collect when you send an enquiry, why, and who sees it." versioned>
      <LegalSection title="What we collect">
        <p>When you submit an enquiry or site visit request we store your name, phone number and/or email address, any message you write, the project you asked about, the time of the request and the IP address it came from.</p>
        <p>If you arrived through a campaign or referral link we also store the campaign parameters (such as UTM values) and the referring page so we can understand which channels produced the enquiry.</p>
      </LegalSection>
      <LegalSection title="Why we use it">
        <ul>
          <li>To respond to your enquiry and arrange site visits.</li>
          <li>To share your enquiry with the builder of the project you asked about and, where a channel partner referred you, that partner.</li>
          <li>To prevent duplicate records and abuse of the forms.</li>
        </ul>
      </LegalSection>
      <LegalSection title="Consent">
        <p>We record your consent, the wording you agreed to (version shown above), the time and the source each time you submit a form. You can ask us to stop contacting you at any time using the <Link href="/contact" className="underline">contact page</Link>.</p>
      </LegalSection>
      <LegalSection title="Retention, access and deletion">
        <p>Retention periods and the procedure for access, correction and deletion requests will be stated here after legal review. Until then, write to us through the contact page and we will handle your request manually.</p>
      </LegalSection>
      <LegalSection title="Cookies and local storage">
        <p>This site stores your saved and compared projects, and campaign parameters for the current visit, in your browser only. These are not sent to us unless you submit a form.</p>
      </LegalSection>
    </LegalPage>
  );
}
