import { db } from "sdk";
import { eq } from "sdk/db";
import { getServerOrThrow } from "../lib/agent.js";
import { requireAdmin } from "../lib/auth.js";
import { cachedLinks, servers, uiState } from "../schema.js";

export default async function (input, ctx) {
  const user = await requireAdmin(ctx);
  const server = await getServerOrThrow(input?.server_id);

  await db.delete(cachedLinks).where(eq(cachedLinks.serverId, server.id)).run();
  await db.delete(servers).where(eq(servers.id, server.id)).run();
  await db
    .update(uiState)
    .set({
      activeServerId: null,
      activeScreen: "dashboard",
      updatedAt: Math.floor(Date.now() / 1000),
    })
    .where(eq(uiState.telegramId, user.id))
    .run();

  return { ok: true };
}
