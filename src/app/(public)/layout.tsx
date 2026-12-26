import { SiteHeader } from "@/components/public/site-header";
import { SiteFooter } from "@/components/public/site-footer";
import { AttributionCapture } from "@/components/public/attribution-capture";
import { JsonLd, organizationLd } from "@/components/public/json-ld";
import { Analytics } from "@/components/seo/analytics";
import { ConsentBanner } from "@/components/seo/consent-banner";
import { siteUrl } from "@/features/public/site";

export const dynamic = "force-dynamic";

export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SiteHeader />
      <main id="main" tabIndex={-1} className="outline-none">
        {children}
      </main>
      <SiteFooter />
      <AttributionCapture />
      <Analytics />
      <ConsentBanner />
      <JsonLd data={organizationLd(siteUrl())} />
    </>
  );
}
