import type { NextRequest } from "next/server";
import { restartGame } from "@/server/game";
import { handleError, json, rateLimit, tooMany } from "@/server/http";
import { isHost, requireHostError, setHostCookie } from "@/server/host";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Host-only RESTART: permanently clears every player, group, depth, answer and timer, logs out all
 * hosts, and opens nothing — the site is back to its first-visit state (HOST / PLAYER).
 * Only a 200 response means the database reset committed.
 */
export async function POST(req: NextRequest) {
  if (!rateLimit(req, "host-restart", 10)) return tooMany();
  try {
    if (!(await isHost(req))) throw requireHostError();
    const { sessionId } = await restartGame();
    const res = json({ ok: true, sessionId });
    setHostCookie(req, res, null);
    return res;
  } catch (e) {
    return handleError(e);
  }
}
