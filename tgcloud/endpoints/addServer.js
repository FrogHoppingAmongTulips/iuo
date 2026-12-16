import { EndpointError, db } from "sdk";
import {
  callAgent,
  normalizeAgentUrl,
  syncServerLinksCache,
  toPublicServer,
} from "../lib/agent.js";
import { requireAdmin } from "../lib/auth.js";
import { servers, uiState } from "../schema.js";

export default async function (input, ctx) {
  const user = await requireAdmin(ctx);
  const name = String(input?.name ?? "").trim();
  const agentToken = String(input?.agent_token ?? "").trim();

  if (!name || name.length > 40) {
    throw new EndpointError("Название сервера должно содержать от 1 до 40 символов.", {
      code: "VALIDATION",
    });
  }
  if (!agentToken) {
    throw new EndpointError("Укажите токен агента.", { code: "VALIDATION" });
  }

  const agentUrl = normalizeAgentUrl(input?.agent_url);
  const health = await callAgent(agentUrl, agentToken, "/health");

  const publicHost =
    typeof health?.public_host === "string" && health.public_host.trim().length > 0
      ? health.public_host.trim()
      : new URL(agentUrl).hostname;
  const hostname =
    typeof health?.hostname === "string" && health.hostname.trim().length > 0
      ? health.hostname.trim()
      : name;

  const now = Math.floor(Date.now() / 1000);
  let inserted;
  try {
    const rows = await db
      .insert(servers)
      .values({
        name,
        agentUrl,
        agentToken,
        publicHost,
        hostname,
        createdAt: now,
      })
      .returning();
    inserted = rows[0];
  } catch {
    throw new EndpointError("Сервер с таким названием уже добавлен.", {
      code: "DUPLICATE_NAME",
    });
  }

  await db
    .insert(uiState)
    .values({
      telegramId: user.id,
      activeServerId: inserted.id,
      activeScreen: "dashboard",
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: uiState.telegramId,
      set: {
        activeServerId: inserted.id,
        activeScreen: "dashboard",
        updatedAt: now,
      },
    })
    .run();

  await syncServerLinksCache(inserted);
  return toPublicServer(inserted);
}
