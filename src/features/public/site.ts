/** Canonical origin for absolute URLs (sitemap, canonical links, structured data). */
export const siteUrl = () => (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
