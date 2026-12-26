import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "../../../admin/_lib/guard";
import { getPost, updatePost } from "@/server/services/marketing-posts";

export const GET = route(async (req, { params }) => json(await getPost(await apiActor(req), (await params).id!)));
export const PATCH = route(async (req, { params, requestId }) => json(await updatePost(await apiActor(req), (await params).id!, await readJson(req, z.unknown()), ctxOf(req, requestId))));
