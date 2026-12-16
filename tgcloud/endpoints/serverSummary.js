import { callAgent, getServerOrThrow, toPublicServer } from "../lib/agent.js";
import { requireAdmin } from "../lib/auth.js";

export default async function (input, ctx) {
  await requireAdmin(ctx);
  const server = await getServerOrThrow(input?.server_id);
  const summary = await callAgent(server.agentUrl, server.agentToken, "/summary");
  return {
    server: toPublicServer(server),
    ...summary,
  };
}
