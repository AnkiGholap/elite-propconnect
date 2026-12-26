import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePermission } from "@/server/auth/session";
import { HttpError } from "@/server/security/api";
import { getPost } from "@/server/services/marketing-posts";
import { PageHeader } from "@/components/admin/page";
import { PostDetail } from "@/components/marketing/post-detail";

export const metadata: Metadata = { title: "Post" };

export default async function PostPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePermission("marketing:read", "/admin/marketing/calendar");
  const { id } = await params;
  const post = await getPost(actor, id).catch((e) => {
    if (e instanceof HttpError && e.status === 404) return null;
    throw e;
  });
  if (!post) notFound();
  return (
    <>
      <PageHeader
        crumbs={[{ label: "Admin", href: "/admin" }, { label: "Marketing", href: "/admin/marketing" }, { label: "Calendar", href: "/admin/marketing/calendar" }, { label: post.projectName ?? "Post" }]}
        title={post.projectName ?? "Post"}
      />
      <PostDetail post={JSON.parse(JSON.stringify(post))} />
    </>
  );
}
