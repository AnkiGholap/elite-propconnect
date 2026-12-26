import type { Metadata } from "next";
import { CompareView } from "@/components/public/compare-view";
import { PageHeader } from "@/components/public/section";

export const metadata: Metadata = {
  title: "Compare projects",
  description: "Compare up to three projects side by side.",
  alternates: { canonical: "/compare" },
  robots: { index: false, follow: true },
};

export default function ComparePage() {
  return (
    <>
      <PageHeader title="Compare projects" intro="Your selection is stored only in this browser." crumbs={[{ href: "/", label: "Home" }, { label: "Compare" }]} />
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <CompareView />
      </div>
    </>
  );
}
