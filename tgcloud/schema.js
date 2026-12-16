import { index, integer, json, sql, table, text, uniqueIndex } from "sdk/db";

export const servers = table(
  "servers",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    agentUrl: text("agent_url").notNull(),
    agentToken: text("agent_token").notNull(),
    publicHost: text("public_host").notNull(),
    hostname: text("hostname").notNull(),
    createdAt: integer("created_at").default(sql`(unixepoch())`),
  },
  (t) => ({
    nameIdx: uniqueIndex("idx_servers_name").on(t.name),
  }),
);

export const uiState = table("ui_state", {
  telegramId: integer("telegram_id").primaryKey(),
  activeServerId: integer("active_server_id"),
  activeScreen: text("active_screen").notNull().default("dashboard"),
  updatedAt: integer("updated_at").default(sql`(unixepoch())`),
});

export const cachedLinks = table(
  "cached_links",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    serverId: integer("server_id").notNull(),
    serverName: text("server_name").notNull(),
    clientId: integer("client_id").notNull(),
    clientName: text("client_name").notNull(),
    links: json("links_json").notNull(),
    updatedAt: integer("updated_at").default(sql`(unixepoch())`),
  },
  (t) => ({
    serverIdx: index("idx_cached_links_server").on(t.serverId),
  }),
);
