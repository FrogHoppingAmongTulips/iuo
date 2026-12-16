import { EndpointError } from "sdk";
import { callAgent, getServerOrThrow, syncServerLinksCache } from "../lib/agent.js";
import { requireAdmin } from "../lib/auth.js";

export default async function (input, ctx) {
  await requireAdmin(ctx);
  const server = await getServerOrThrow(input?.server_id);
  const name = String(input?.name ?? "").trim();
  if (!name || name.length > 48) {
    throw new EndpointError("Имя клиента должно содержать от 1 до 48 символов.", {
      code: "VALIDATION",
    });
  }
  const client = await callAgent(server.agentUrl, server.agentToken, "/clients", {
    method: "POST",
    json: { name },
  });
  await syncServerLinksCache(server);
  return client;
}
