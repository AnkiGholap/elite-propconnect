import type { Metadata, Viewport } from "next";
import { Cormorant_Garamond, Instrument_Sans } from "next/font/google";
import "./globals.css";
import { appOrigin } from "@/lib/app-origin";

const display = Cormorant_Garamond({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-cormorant", display: "swap" });
const sans = Instrument_Sans({ subsets: ["latin"], variable: "--font-instrument", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(appOrigin()),
  title: { default: "ElitePropConnect", template: "%s · ElitePropConnect" },
  description: "Premium residences across India, curated with builders and channel partners.",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#410d1c" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const env = process.env.APP_ENV ?? "local";
  return (
    <html lang="en" className={`${display.variable} ${sans.variable}`}>
      <body>
        <a href="#main" className="skip-link">Skip to content</a>
        {env !== "production" && (
          <div role="note" className="bg-charcoal text-ivory text-xs text-center py-1 tracking-wide">
            {env.toUpperCase()} environment — synthetic data only
          </div>
        )}
        {children}
      </body>
    </html>
  );
}
