import { api, db, kv } from "sdk";
import { asc, eq } from "sdk/db";
import { toPublicServer } from "../lib/agent.js";
import { requireAdmin } from "../lib/auth.js";
import { servers, uiState } from "../schema.js";

export default async function (input, ctx) {
  const user = await requireAdmin(ctx);

  const origin = typeof input?.origin === "string" ? input.origin.trim() : "";
  if (origin.startsWith("https://")) {
    const saved = await kv.get("mini_app_url");
    if (saved !== origin) {
      await kv.set("mini_app_url", origin);
      try {
        await api.setChatMenuButton({
          menu_button: {
            type: "web_app",
            text: "Панель",
            web_app: { url: origin },
          },
        });
      } catch (err) {
        console.warn("setChatMenuButton failed", err?.message ?? err);
      }
    }
  }

  const serverRows = await db.select().from(servers).orderBy(asc(servers.id)).all();
  const stateRow = await db
    .select()
    .from(uiState)
    .where(eq(uiState.telegramId, user.id))
    .get();

  return {
    user: {
      id: user.id,
      first_name: user.first_name ?? null,
      username: user.username ?? null,
    },
    ui_state: {
      active_server_id: stateRow?.activeServerId ?? null,
      active_screen: stateRow?.activeScreen ?? "dashboard",
    },
    servers: serverRows.map(toPublicServer),
  };
}
