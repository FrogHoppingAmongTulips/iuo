import { EndpointError } from "sdk";
import { callAgent, getServerOrThrow, syncServerLinksCache } from "../lib/agent.js";
import { requireAdmin } from "../lib/auth.js";

const ALLOWED_PROTOCOLS = new Set(["vless_vision", "vless_xhttp", "hysteria2"]);

export default async function (input, ctx) {
  await requireAdmin(ctx);
  const server = await getServerOrThrow(input?.server_id);
  const kind = String(input?.kind ?? "").trim();
  if (!ALLOWED_PROTOCOLS.has(kind)) {
    throw new EndpointError("Неизвестный протокол.", { code: "INVALID_PROTOCOL" });
  }
  const res = await callAgent(
    server.agentUrl,
    server.agentToken,
    `/protocols/${kind}/toggle`,
    { method: "POST" },
  );
  await syncServerLinksCache(server);
  return res;
}
