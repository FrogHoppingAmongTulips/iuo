import { EndpointError } from "sdk";
import { callAgent, getServerOrThrow, syncServerLinksCache } from "../lib/agent.js";
import { requireAdmin } from "../lib/auth.js";

export default async function (input, ctx) {
  await requireAdmin(ctx);
  const server = await getServerOrThrow(input?.server_id);
  const clientId = Number(input?.client_id);
  if (!Number.isInteger(clientId) || clientId <= 0) {
    throw new EndpointError("Некорректный идентификатор клиента.", {
      code: "INVALID_CLIENT_ID",
    });
  }
  await callAgent(server.agentUrl, server.agentToken, `/clients/${clientId}`, {
    method: "DELETE",
  });
  await syncServerLinksCache(server);
  return { ok: true };
}
