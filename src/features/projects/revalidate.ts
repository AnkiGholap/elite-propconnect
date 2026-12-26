import "server-only";
import { revalidatePath, revalidateTag } from "next/cache";

/** Invalidates public pages and the sitemap after a publish/archive. Called from the route layer only. */
export function revalidatePublicProjects(slugs: (string | null | undefined)[]) {
  revalidateTag("projects", "max");
  revalidatePath("/");
  revalidatePath("/projects");
  revalidatePath("/sitemap.xml");
  for (const slug of new Set(slugs.filter((s): s is string => !!s))) revalidatePath(`/projects/${slug}`);
}
