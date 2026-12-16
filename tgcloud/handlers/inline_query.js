import { api, db } from "sdk";
import { escapeHtml } from "../lib/agent.js";
import { isAdminUser } from "../lib/auth.js";
import { cachedLinks } from "../schema.js";

export default async function (inlineQuery) {
  const allowed = await isAdminUser(inlineQuery?.from);
  if (!allowed) {
    await api.answerInlineQuery({
      inline_query_id: inlineQuery.id,
      results: [],
      is_personal: true,
      cache_time: 1,
    });
    return;
  }

  const needle = String(inlineQuery.query ?? "").trim().toLowerCase();
  const rows = await db.select().from(cachedLinks).all();
  const results = [];

  for (const row of rows) {
    const matches =
      needle.length === 0 ||
      row.clientName.toLowerCase().includes(needle) ||
      row.serverName.toLowerCase().includes(needle);
    if (!matches) {
      continue;
    }

    const links = Array.isArray(row.links) ? row.links : [];
    if (links.length === 0) {
      continue;
    }

    if (links.length > 1) {
      let body = `<b>VPN — ${escapeHtml(row.clientName)} (${escapeHtml(row.serverName)})</b>\n`;
      for (const link of links) {
        body += `\n<b>${escapeHtml(link.title)}</b>\n<code>${escapeHtml(link.uri)}</code>\n`;
      }
      results.push({
        type: "article",
        id: `all-${row.serverId}-${row.clientId}`,
        title: `Все протоколы — ${row.clientName} (${row.serverName})`,
        description: `Протоколов: ${links.length}`,
        input_message_content: {
          message_text: body,
          parse_mode: "HTML",
        },
      });
    }

    for (const link of links) {
      const body = `<b>${escapeHtml(link.title)} — ${escapeHtml(row.clientName)} (${escapeHtml(row.serverName)})</b>\n<code>${escapeHtml(link.uri)}</code>`;
      results.push({
        type: "article",
        id: `one-${row.serverId}-${row.clientId}-${link.protocol}`,
        title: `${link.title} — ${row.clientName} (${row.serverName})`,
        description: link.label,
        input_message_content: {
          message_text: body,
          parse_mode: "HTML",
        },
      });
      if (results.length >= 45) {
        break;
      }
    }

    if (results.length >= 45) {
      break;
    }
  }

  await api.answerInlineQuery({
    inline_query_id: inlineQuery.id,
    results,
    is_personal: true,
    cache_time: 1,
  });
}
