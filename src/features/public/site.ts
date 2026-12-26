import { appOrigin } from "@/lib/app-origin";
/** Canonical origin for absolute URLs (sitemap, canonical links, structured data). */
export const siteUrl = () => appOrigin();
