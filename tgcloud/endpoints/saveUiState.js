import { db } from "sdk";
import { requireAdmin } from "../lib/auth.js";
import { uiState } from "../schema.js";

export default async function (input, ctx) {
  const user = await requireAdmin(ctx);
  const activeServerId =
    typeof input?.active_server_id === "number" ? input.active_server_id : null;
  const activeScreen =
    typeof input?.active_screen === "string" && input.active_screen.trim().length > 0
      ? input.active_screen.trim()
      : "dashboard";
  const now = Math.floor(Date.now() / 1000);

  await db
    .insert(uiState)
    .values({
      telegramId: user.id,
      activeServerId,
      activeScreen,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: uiState.telegramId,
      set: {
        activeServerId,
        activeScreen,
        updatedAt: now,
      },
    })
    .run();

  return { ok: true };
}
