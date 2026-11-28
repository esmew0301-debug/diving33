import type { NextRequest } from "next/server";
import { getPublicState } from "@/server/game";
import { diverToken, handleError, json, rateLimit, tooMany } from "@/server/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Token-less polls (homepage, "waiting for the host", right after a RESTART) come from the whole class
// on one campus IP, so they share the generous per-IP budget instead of the per-diver one.
export async function GET(req: NextRequest) {
  if (!rateLimit(req, "state", 150, 3000, 3000)) return tooMany();
  try {
    return json(await getPublicState(diverToken(req)));
  } catch (e) {
    return handleError(e);
  }
}
