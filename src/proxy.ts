import { NextResponse, type NextRequest } from "next/server";

const isDev = process.env.NODE_ENV !== "production";

function buildCsp(): string {
  const mapEnabled = !!process.env.NEXT_PUBLIC_MAP_STYLE_URL;
  const analytics = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID ? " https://www.googletagmanager.com https://www.google-analytics.com" : "";
  // Next injects inline bootstrap scripts; without per-request nonces (which force dynamic rendering) 'unsafe-inline' is required.
  const script = `'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}${analytics}`;
  const connect = `'self'${mapEnabled ? " https:" : ""}${isDev ? " ws: wss:" : ""}${analytics}`;
  const img = `'self' data: blob:${mapEnabled ? " https:" : ""}${analytics}`;
  const directives = [
    "default-src 'self'",
    `script-src ${script}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src ${img}`,
    "font-src 'self' data:",
    `connect-src ${connect}`,
    "worker-src 'self' blob:",
    "child-src blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ];
  if (!isDev) directives.push("upgrade-insecure-requests");
  return directives.join("; ");
}

const csp = buildCsp();

export function proxy(request: NextRequest) {
  // Always mint the ID server-side; a client-supplied value must never reach logs.
  const requestId = crypto.randomUUID();
  const headers = new Headers(request.headers);
  headers.set("x-request-id", requestId);

  const response = NextResponse.next({ request: { headers } });
  response.headers.set("x-request-id", requestId);
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [{ source: "/((?!_next/static|_next/image|favicon.ico|.*\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff2?)$).*)" }],
};
