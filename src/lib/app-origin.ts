const withHttps = (host?: string) => {
  if (!host) return undefined;
  return (host.startsWith("http") ? host : `https://${host}`).replace(/\/$/, "");
};

/** Public origin of this deployment. APP_URL wins; otherwise the Vercel-provided host; otherwise localhost. */
export function appOrigin(): string {
  const explicit = process.env.APP_URL || process.env.BETTER_AUTH_URL;
  if (explicit) return explicit.replace(/\/$/, "");
  if (process.env.VERCEL_ENV === "production") {
    return withHttps(process.env.VERCEL_PROJECT_PRODUCTION_URL) ?? withHttps(process.env.VERCEL_URL) ?? "http://localhost:3000";
  }
  return withHttps(process.env.VERCEL_URL) ?? "http://localhost:3000";
}

/** Origins allowed to submit auth requests: the canonical origin plus this deployment's own Vercel hosts. */
export function trustedOrigins(): string[] {
  const list = [
    appOrigin(),
    withHttps(process.env.VERCEL_URL),
    withHttps(process.env.VERCEL_BRANCH_URL),
    withHttps(process.env.VERCEL_PROJECT_PRODUCTION_URL),
  ].filter((o): o is string => !!o);
  return [...new Set(list)];
}
