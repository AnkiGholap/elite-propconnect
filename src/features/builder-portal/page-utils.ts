import "server-only";
import { notFound, redirect } from "next/navigation";
import { ForbiddenError } from "@/server/permissions";
import { HttpError } from "@/server/security/api";

/** Hidden or missing objects render the 404 page; lost access leaves the workspace. */
export async function orNotFound<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) notFound();
    if (e instanceof ForbiddenError) redirect("/forbidden");
    throw e;
  }
}

export const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
