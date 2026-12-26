const LINE_SEPARATORS = new RegExp("[\\u2028\\u2029]", "g");

/** Serialises structured data safely for inline script tags (escapes characters that could close the tag). */
export function JsonLd({ data }: { data: Record<string, unknown> | Record<string, unknown>[] }) {
  const body = JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(LINE_SEPARATORS, (c) => `\\u${c.charCodeAt(0).toString(16)}`);
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: body }} />;
}

export function breadcrumbLd(base: string, trail: { name: string; path: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: trail.map((t, i) => ({ "@type": "ListItem", position: i + 1, name: t.name, item: `${base}${t.path}` })),
  };
}

export function organizationLd(base: string) {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "ElitePropConnect",
    url: base,
  };
}
