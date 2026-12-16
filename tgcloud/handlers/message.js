import { api, kv } from "sdk";
import { isAdminUser } from "../lib/auth.js";

export default async function (message) {
  if (!message?.from || !message?.chat) {
    return;
  }
  const allowed = await isAdminUser(message.from);
  if (!allowed) {
    return;
  }

  const miniAppUrl = await kv.get("mini_app_url");
  const text = miniAppUrl
    ? "Панель управления серверами и VPN готова. Нажмите кнопку ниже, чтобы открыть приложение."
    : "Бот работает на серверах Telegram.\n\nОткройте Mini App через кнопку меню бота или настройте кнопку меню в @BotFather с адресом https://app....tgcloud.ai, который вывел tgcloud push.";

  const payload = {
    chat_id: message.chat.id,
    text,
  };

  if (typeof miniAppUrl === "string" && miniAppUrl.startsWith("https://")) {
    payload.reply_markup = {
      inline_keyboard: [
        [
          {
            text: "Открыть приложение",
            web_app: { url: miniAppUrl },
          },
        ],
      ],
    };
  }

  await api.sendMessage(payload);
}
