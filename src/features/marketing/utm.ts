export type UtmParams = { source: string; medium: string; campaign: string; content?: string };

/** Appends UTM parameters, replacing any existing utm_* values. */
export function withUtm(url: string, utm: UtmParams): string {
  const u = new URL(url);
  for (const k of [...u.searchParams.keys()]) if (k.startsWith("utm_")) u.searchParams.delete(k);
  u.searchParams.set("utm_source", utm.source);
  u.searchParams.set("utm_medium", utm.medium);
  u.searchParams.set("utm_campaign", utm.campaign);
  if (utm.content) u.searchParams.set("utm_content", utm.content);
  return u.toString();
}

export const campaignUtmKey = (campaignId: string) => `cmp_${campaignId}`;
export const postUtmKey = (creativeId: string) => `post_${creativeId}`;

export function sameOrigin(url: string, siteOrigin: string): boolean {
  try {
    const u = new URL(url);
    const s = new URL(siteOrigin);
    return (u.protocol === "https:" || u.protocol === "http:") && u.protocol === s.protocol && u.host === s.host && !u.username && !u.password;
  } catch {
    return false;
  }
}
