import { callAgent, getServerOrThrow } from "../lib/agent.js";
import { requireAdmin } from "../lib/auth.js";

export default async function (input, ctx) {
  await requireAdmin(ctx);
  const server = await getServerOrThrow(input?.server_id);
  return callAgent(server.agentUrl, server.agentToken, "/restart", { method: "POST" });
}
