import type { MetadataRoute } from "next";
import { siteUrl } from "@/features/public/site";

export default function robots(): MetadataRoute.Robots {
  const base = siteUrl();
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/admin", "/partner", "/builder", "/api", "/account", "/login", "/register", "/compare"] }],
    sitemap: `${base}/sitemap.xml`,
    host: base,
  };
}
