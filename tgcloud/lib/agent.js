import { EndpointError, db, fetch } from "sdk";
import { eq } from "sdk/db";
import { cachedLinks, servers } from "../schema.js";

export function normalizeAgentUrl(raw) {
  const trimmed = String(raw ?? "").trim().replace(/\/+$/, "");
  if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) {
    throw new EndpointError("URL агента должен начинаться с http:// или https://.", {
      code: "INVALID_URL",
    });
  }
  return trimmed;
}

export function toPublicServer(row) {
  return {
    id: row.id,
    name: row.name,
    host: row.publicHost,
    hostname: row.hostname,
    agent_url: row.agentUrl,
  };
}

export async function getServerOrThrow(serverId) {
  const id = Number(serverId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new EndpointError("Некорректный идентификатор сервера.", {
      code: "INVALID_SERVER_ID",
    });
  }
  const row = await db.select().from(servers).where(eq(servers.id, id)).get();
  if (!row) {
    throw new EndpointError("Сервер не найден.", { code: "NOT_FOUND" });
  }
  return row;
}

export async function callAgent(agentUrl, agentToken, path, options = {}) {
  const url = `${agentUrl}${path}`;
  const headers = {
    Accept: "application/json",
    Authorization: `Bearer ${agentToken}`,
  };
  let body;
  if (options.json !== undefined) {
    body = fetch.body.json(options.json);
  }

  let res;
  try {
    res = await fetch(url, {
      method: options.method ?? "GET",
      headers,
      body,
    });
  } catch (err) {
    throw new EndpointError(
      `Нет связи с агентом на VPS (${err?.message ?? "ошибка сети"}).`,
      { code: "AGENT_UNREACHABLE" },
    );
  }

  if (res.status === 204) {
    return null;
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const message =
      typeof data?.error === "string" && data.error.trim().length > 0
        ? data.error
        : `Агент вернул ошибку HTTP ${res.status}.`;
    throw new EndpointError(message, { code: "AGENT_ERROR", status: res.status });
  }

  return data;
}

export async function syncServerLinksCache(serverRow) {
  try {
    const allItems = await callAgent(serverRow.agentUrl, serverRow.agentToken, "/all-links");
    await db.delete(cachedLinks).where(eq(cachedLinks.serverId, serverRow.id)).run();
    if (!Array.isArray(allItems) || allItems.length === 0) {
      return;
    }
    const now = Math.floor(Date.now() / 1000);
    const values = allItems.map((item) => ({
      serverId: serverRow.id,
      serverName: serverRow.name,
      clientId: Number(item.client_id),
      clientName: String(item.client_name),
      links: Array.isArray(item.links) ? item.links : [],
      updatedAt: now,
    }));
    await db.insert(cachedLinks).values(values).run();
  } catch (err) {
    console.warn("cache sync failed", err?.message ?? err);
  }
}

export function escapeHtml(raw) {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
