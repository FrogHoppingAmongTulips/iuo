use crate::bot::{BotState, PendingInput};
use crate::core::links::render_qr_png;
use crate::core::monitor::{ListeningPort, format_metrics_summary};
use crate::core::xray::ProtocolKind;
use std::sync::Arc;
use teloxide::payloads::{EditMessageTextSetters, SendMessageSetters, SendPhotoSetters};
use teloxide::prelude::*;
use teloxide::types::{
    InlineKeyboardButton, InlineKeyboardMarkup, InputFile, MaybeInaccessibleMessage, MessageId,
    ParseMode, WebAppInfo,
};
use teloxide::utils::html;

pub async fn handle_message(bot: Bot, msg: Message, state: Arc<BotState>) -> ResponseResult<()> {
    let Some(user) = msg.from.as_ref() else {
        return Ok(());
    };
    if !state.is_admin(user.id) {
        return Ok(());
    }
    let user_id = user.id.0 as i64;
    let chat_id = msg.chat.id;
    let text = msg.text().unwrap_or_default().trim();

    if text == "/start" || text == "/menu" {
        state.clear_pending(user_id).await;
        open_last_context(&bot, chat_id, None, user_id, &state).await?;
        return Ok(());
    }

    if text == "/cancel" {
        state.clear_pending(user_id).await;
        open_last_context(&bot, chat_id, None, user_id, &state).await?;
        return Ok(());
    }

    let Some(pending) = state.take_pending(user_id).await else {
        open_last_context(&bot, chat_id, None, user_id, &state).await?;
        return Ok(());
    };

    match pending {
        PendingInput::ServerName => {
            if text.is_empty() || text.len() > 40 {
                state.set_pending(user_id, PendingInput::ServerName).await;
                bot.send_message(
                    chat_id,
                    "Имя сервера должно содержать от 1 до 40 символов. Повторите ввод:",
                )
                .reply_markup(cancel_keyboard())
                .await?;
                return Ok(());
            }
            state
                .set_pending(
                    user_id,
                    PendingInput::ServerEndpoint {
                        name: text.to_string(),
                    },
                )
                .await;
            bot.send_message(
                chat_id,
                "Введите адрес подключения в одном из форматов:\n<code>IP</code>, <code>IP:порт</code>, <code>user@IP</code> или <code>user@IP:порт</code>\n(по умолчанию пользователь <code>root</code>, порт <code>22</code>).",
            )
            .parse_mode(ParseMode::Html)
            .reply_markup(cancel_keyboard())
            .await?;
        }
        PendingInput::ServerEndpoint { name } => match parse_ssh_endpoint(text) {
            Some((username, host, port)) => {
                state
                    .set_pending(
                        user_id,
                        PendingInput::ServerPassword {
                            name,
                            host: host.clone(),
                            port,
                            username: username.clone(),
                        },
                    )
                    .await;
                bot.send_message(
                    chat_id,
                    format!(
                        "Подключение: <code>{}@{}:{}</code>\n\nОтправьте SSH-пароль. Сообщение будет сразу удалено из чата, а на сервер установится ключ Ed25519.",
                        html::escape(&username),
                        html::escape(&host),
                        port
                    ),
                )
                .parse_mode(ParseMode::Html)
                .reply_markup(cancel_keyboard())
                .await?;
            }
            None => {
                state
                    .set_pending(user_id, PendingInput::ServerEndpoint { name })
                    .await;
                bot.send_message(
                    chat_id,
                    "Некорректный формат адреса. Пример: <code>198.51.100.10</code> или <code>root@198.51.100.10:22</code>.",
                )
                .parse_mode(ParseMode::Html)
                .reply_markup(cancel_keyboard())
                .await?;
            }
        },
        PendingInput::ServerPassword {
            name,
            host,
            port,
            username,
        } => {
            let _ = bot.delete_message(chat_id, msg.id).await;
            if text.is_empty() {
                state
                    .set_pending(
                        user_id,
                        PendingInput::ServerPassword {
                            name,
                            host,
                            port,
                            username,
                        },
                    )
                    .await;
                bot.send_message(chat_id, "Пароль не может быть пустым. Отправьте пароль:")
                    .reply_markup(cancel_keyboard())
                    .await?;
                return Ok(());
            }

            let status_msg = bot
                .send_message(chat_id, "Подключаюсь по SSH и устанавливаю ключ Ed25519...")
                .await?;

            match state
                .core
                .add_server_with_password(&name, &host, port, &username, text)
                .await
            {
                Ok(server) => {
                    let _ = state
                        .core
                        .set_ui_state(user_id, Some(server.id), "dashboard")
                        .await;
                    render_dashboard(&bot, chat_id, Some(status_msg.id), server.id, &state).await?;
                }
                Err(err) => {
                    bot.edit_message_text(
                        chat_id,
                        status_msg.id,
                        format!(
                            "Не удалось подключиться к серверу:\n<code>{}</code>",
                            html::escape(&err.to_string())
                        ),
                    )
                    .parse_mode(ParseMode::Html)
                    .reply_markup(servers_back_keyboard())
                    .await?;
                }
            }
        }
        PendingInput::ClientName { server_id } => {
            if text.is_empty() || text.len() > 48 {
                state
                    .set_pending(user_id, PendingInput::ClientName { server_id })
                    .await;
                bot.send_message(
                    chat_id,
                    "Имя клиента должно содержать от 1 до 48 символов. Повторите ввод:",
                )
                .reply_markup(cancel_keyboard())
                .await?;
                return Ok(());
            }

            let status_msg = bot
                .send_message(chat_id, "Создаю клиента и обновляю конфигурацию Xray...")
                .await?;

            match state.core.create_client(server_id, text).await {
                Ok(client) => {
                    render_client_card(
                        &bot,
                        chat_id,
                        Some(status_msg.id),
                        server_id,
                        client.id,
                        &state,
                    )
                    .await?;
                }
                Err(err) => {
                    bot.edit_message_text(
                        chat_id,
                        status_msg.id,
                        format!(
                            "Не удалось создать клиента:\n<code>{}</code>",
                            html::escape(&err.to_string())
                        ),
                    )
                    .parse_mode(ParseMode::Html)
                    .reply_markup(InlineKeyboardMarkup::new(vec![vec![
                        InlineKeyboardButton::callback(
                            "К клиентам",
                            format!("cli:list:{server_id}"),
                        ),
                    ]]))
                    .await?;
                }
            }
        }
    }

    Ok(())
}

pub async fn handle_callback(
    bot: Bot,
    q: CallbackQuery,
    state: Arc<BotState>,
) -> ResponseResult<()> {
    if !state.is_admin(q.from.id) {
        let _ = bot.answer_callback_query(q.id).await;
        return Ok(());
    }
    let _ = bot.answer_callback_query(q.id).await;

    let Some(data) = q.data else {
        return Ok(());
    };
    let Some(MaybeInaccessibleMessage::Regular(message)) = q.message else {
        return Ok(());
    };
    let chat_id = message.chat.id;
    let msg_id = message.id;
    let user_id = q.from.id.0 as i64;

    if data == "cancel" {
        state.clear_pending(user_id).await;
        open_last_context(&bot, chat_id, Some(msg_id), user_id, &state).await?;
        return Ok(());
    }

    if data == "srv:list" {
        state.clear_pending(user_id).await;
        render_servers_list(&bot, chat_id, Some(msg_id), user_id, &state).await?;
        return Ok(());
    }

    if data == "srv:add" {
        state.set_pending(user_id, PendingInput::ServerName).await;
        send_or_edit(
            &bot,
            chat_id,
            Some(msg_id),
            "Введите название нового сервера (например, <code>DE-1</code> или <code>Финляндия</code>):",
            cancel_keyboard(),
        )
        .await?;
        return Ok(());
    }

    if let Some(id_str) = data.strip_prefix("srv:open:")
        && let Ok(server_id) = id_str.parse::<i64>()
    {
        let _ = state
            .core
            .set_ui_state(user_id, Some(server_id), "dashboard")
            .await;
        render_dashboard(&bot, chat_id, Some(msg_id), server_id, &state).await?;
        return Ok(());
    }

    if let Some(id_str) = data.strip_prefix("srv:del_ask:")
        && let Ok(server_id) = id_str.parse::<i64>()
    {
        if let Ok(server) = state.core.get_server(server_id).await {
            let kb = InlineKeyboardMarkup::new(vec![
                vec![InlineKeyboardButton::callback(
                    "Да, удалить из бота",
                    format!("srv:del_yes:{server_id}"),
                )],
                vec![InlineKeyboardButton::callback(
                    "Отмена",
                    format!("srv:open:{server_id}"),
                )],
            ]);
            send_or_edit(
                &bot,
                chat_id,
                Some(msg_id),
                &format!(
                    "Удалить сервер <b>{}</b> (<code>{}</code>) из бота?\nФайлы на самом VPS затронуты не будут.",
                    html::escape(&server.name),
                    html::escape(&server.host)
                ),
                kb,
            )
            .await?;
        }
        return Ok(());
    }

    if let Some(id_str) = data.strip_prefix("srv:del_yes:")
        && let Ok(server_id) = id_str.parse::<i64>()
    {
        let _ = state.core.delete_server(server_id).await;
        let _ = state.core.set_ui_state(user_id, None, "servers").await;
        render_servers_list(&bot, chat_id, Some(msg_id), user_id, &state).await?;
        return Ok(());
    }

    if let Some(id_str) = data.strip_prefix("proto:menu:")
        && let Ok(server_id) = id_str.parse::<i64>()
    {
        let _ = state
            .core
            .set_ui_state(user_id, Some(server_id), "protocols")
            .await;
        render_protocols(&bot, chat_id, Some(msg_id), server_id, &state, None).await?;
        return Ok(());
    }

    if let Some(rest) = data.strip_prefix("proto:toggle:") {
        let mut parts = rest.splitn(2, ':');
        if let (Some(id_str), Some(proto_str)) = (parts.next(), parts.next())
            && let (Ok(server_id), Some(kind)) =
                (id_str.parse::<i64>(), ProtocolKind::parse(proto_str))
        {
            send_or_edit(
                &bot,
                chat_id,
                Some(msg_id),
                &format!(
                    "Настраиваю <b>{}</b> на сервере (установка Xray и проверка конфига могут занять до 30 секунд)...",
                    html::escape(kind.title())
                ),
                InlineKeyboardMarkup::default(),
            )
            .await?;

            let notice = match state.core.toggle_protocol(server_id, kind).await {
                Ok(true) => format!("Протокол {} включён и применён.", kind.title()),
                Ok(false) => format!("Протокол {} отключён.", kind.title()),
                Err(err) => format!("Ошибка: {err}"),
            };
            render_protocols(
                &bot,
                chat_id,
                Some(msg_id),
                server_id,
                &state,
                Some(&notice),
            )
            .await?;
        }
        return Ok(());
    }

    if let Some(id_str) = data.strip_prefix("mon:stats:")
        && let Ok(server_id) = id_str.parse::<i64>()
    {
        send_or_edit(
            &bot,
            chat_id,
            Some(msg_id),
            "Собираю метрики сервера...",
            InlineKeyboardMarkup::default(),
        )
        .await?;

        let text = match state.core.collect_server_summary(server_id).await {
            Ok(summary) => format!(
                "<pre>{}</pre>",
                html::escape(&format_metrics_summary(
                    &summary.server.name,
                    &summary.server.host,
                    &summary.metrics,
                    summary.active_protocols,
                    summary.clients_count,
                ))
            ),
            Err(err) => format!(
                "Не удалось получить сводку сервера:\n<code>{}</code>",
                html::escape(&err.to_string())
            ),
        };
        let kb = InlineKeyboardMarkup::new(vec![
            vec![
                InlineKeyboardButton::callback("Обновить", format!("mon:stats:{server_id}")),
                InlineKeyboardButton::callback("Порты", format!("mon:ports:{server_id}")),
            ],
            vec![InlineKeyboardButton::callback(
                "Назад к серверу",
                format!("srv:open:{server_id}"),
            )],
        ]);
        send_or_edit(&bot, chat_id, Some(msg_id), &text, kb).await?;
        return Ok(());
    }

    if let Some(id_str) = data.strip_prefix("mon:ports:")
        && let Ok(server_id) = id_str.parse::<i64>()
    {
        send_or_edit(
            &bot,
            chat_id,
            Some(msg_id),
            "Проверяю открытые порты на сервере...",
            InlineKeyboardMarkup::default(),
        )
        .await?;

        let text = match state.core.check_server_ports(server_id).await {
            Ok((server, ports, protocols)) => format_ports_report(&server.name, &ports, &protocols),
            Err(err) => format!(
                "Не удалось проверить порты:\n<code>{}</code>",
                html::escape(&err.to_string())
            ),
        };
        let kb = InlineKeyboardMarkup::new(vec![
            vec![
                InlineKeyboardButton::callback("Обновить", format!("mon:ports:{server_id}")),
                InlineKeyboardButton::callback("Сводка", format!("mon:stats:{server_id}")),
            ],
            vec![InlineKeyboardButton::callback(
                "Назад к серверу",
                format!("srv:open:{server_id}"),
            )],
        ]);
        send_or_edit(&bot, chat_id, Some(msg_id), &text, kb).await?;
        return Ok(());
    }

    if let Some(id_str) = data.strip_prefix("mon:restart:")
        && let Ok(server_id) = id_str.parse::<i64>()
    {
        send_or_edit(
            &bot,
            chat_id,
            Some(msg_id),
            "Проверяю конфигурацию и перезапускаю Xray...",
            InlineKeyboardMarkup::default(),
        )
        .await?;

        let text = match state.core.restart_server_xray(server_id).await {
            Ok(status) => format!(
                "Перезапуск Xray выполнен. Текущий статус: <b>{}</b>.",
                html::escape(&status.label())
            ),
            Err(err) => format!(
                "Ошибка перезапуска Xray:\n<code>{}</code>",
                html::escape(&err.to_string())
            ),
        };
        let kb = InlineKeyboardMarkup::new(vec![vec![InlineKeyboardButton::callback(
            "Назад к серверу",
            format!("srv:open:{server_id}"),
        )]]);
        send_or_edit(&bot, chat_id, Some(msg_id), &text, kb).await?;
        return Ok(());
    }

    if let Some(id_str) = data.strip_prefix("cli:list:")
        && let Ok(server_id) = id_str.parse::<i64>()
    {
        let _ = state
            .core
            .set_ui_state(user_id, Some(server_id), "clients")
            .await;
        render_clients_list(&bot, chat_id, Some(msg_id), server_id, &state).await?;
        return Ok(());
    }

    if let Some(id_str) = data.strip_prefix("cli:add:")
        && let Ok(server_id) = id_str.parse::<i64>()
    {
        state
            .set_pending(user_id, PendingInput::ClientName { server_id })
            .await;
        send_or_edit(
            &bot,
            chat_id,
            Some(msg_id),
            "Введите имя нового клиента (например, <code>Максим</code> или <code>iPhone</code>):",
            cancel_keyboard(),
        )
        .await?;
        return Ok(());
    }

    if let Some(rest) = data.strip_prefix("cli:view:") {
        let mut parts = rest.split(':');
        if let (Some(s), Some(c)) = (parts.next(), parts.next())
            && let (Ok(server_id), Ok(client_id)) = (s.parse::<i64>(), c.parse::<i64>())
        {
            render_client_card(&bot, chat_id, Some(msg_id), server_id, client_id, &state).await?;
        }
        return Ok(());
    }

    if let Some(rest) = data.strip_prefix("cli:all_text:") {
        let mut parts = rest.split(':');
        if let (Some(s), Some(c)) = (parts.next(), parts.next())
            && let (Ok(server_id), Ok(client_id)) = (s.parse::<i64>(), c.parse::<i64>())
        {
            send_all_links_text(&bot, chat_id, server_id, client_id, &state).await?;
        }
        return Ok(());
    }

    if let Some(rest) = data.strip_prefix("cli:all_qr:") {
        let mut parts = rest.split(':');
        if let (Some(s), Some(c)) = (parts.next(), parts.next())
            && let (Ok(server_id), Ok(client_id)) = (s.parse::<i64>(), c.parse::<i64>())
        {
            send_all_qr_codes(&bot, chat_id, server_id, client_id, &state).await?;
        }
        return Ok(());
    }

    if let Some(rest) = data.strip_prefix("cli:one:") {
        let mut parts = rest.split(':');
        if let (Some(s), Some(c), Some(p)) = (parts.next(), parts.next(), parts.next())
            && let (Ok(server_id), Ok(client_id), Some(kind)) =
                (s.parse::<i64>(), c.parse::<i64>(), ProtocolKind::parse(p))
        {
            send_single_protocol_qr(&bot, chat_id, server_id, client_id, kind, &state).await?;
        }
        return Ok(());
    }

    if let Some(rest) = data.strip_prefix("cli:del_ask:") {
        let mut parts = rest.split(':');
        if let (Some(s), Some(c)) = (parts.next(), parts.next())
            && let (Ok(server_id), Ok(client_id)) = (s.parse::<i64>(), c.parse::<i64>())
            && let Ok(client) = state.core.get_client(client_id).await
        {
            let kb = InlineKeyboardMarkup::new(vec![
                vec![InlineKeyboardButton::callback(
                    "Да, удалить клиента",
                    format!("cli:del_yes:{server_id}:{client_id}"),
                )],
                vec![InlineKeyboardButton::callback(
                    "Отмена",
                    format!("cli:view:{server_id}:{client_id}"),
                )],
            ]);
            send_or_edit(
                &bot,
                chat_id,
                Some(msg_id),
                &format!(
                    "Удалить клиента <b>{}</b> и отозвать его доступ на сервере?",
                    html::escape(&client.name)
                ),
                kb,
            )
            .await?;
        }
        return Ok(());
    }

    if let Some(rest) = data.strip_prefix("cli:del_yes:") {
        let mut parts = rest.split(':');
        if let (Some(s), Some(c)) = (parts.next(), parts.next())
            && let (Ok(server_id), Ok(client_id)) = (s.parse::<i64>(), c.parse::<i64>())
        {
            send_or_edit(
                &bot,
                chat_id,
                Some(msg_id),
                "Удаляю клиента и обновляю Xray...",
                InlineKeyboardMarkup::default(),
            )
            .await?;

            match state.core.delete_client(server_id, client_id).await {
                Ok(_) => {
                    render_clients_list(&bot, chat_id, Some(msg_id), server_id, &state).await?
                }
                Err(err) => {
                    send_or_edit(
                        &bot,
                        chat_id,
                        Some(msg_id),
                        &format!(
                            "Не удалось удалить клиента:\n<code>{}</code>",
                            html::escape(&err.to_string())
                        ),
                        InlineKeyboardMarkup::new(vec![vec![InlineKeyboardButton::callback(
                            "К клиентам",
                            format!("cli:list:{server_id}"),
                        )]]),
                    )
                    .await?;
                }
            }
        }
    }

    Ok(())
}

async fn open_last_context(
    bot: &Bot,
    chat_id: ChatId,
    msg_id: Option<MessageId>,
    user_id: i64,
    state: &BotState,
) -> ResponseResult<()> {
    if let Ok(Some(ui)) = state.core.get_ui_state(user_id).await
        && let Some(server_id) = ui.active_server_id
        && state.core.get_server(server_id).await.is_ok()
    {
        match ui.active_screen.as_str() {
            "protocols" => {
                render_protocols(bot, chat_id, msg_id, server_id, state, None).await?;
                return Ok(());
            }
            "clients" => {
                render_clients_list(bot, chat_id, msg_id, server_id, state).await?;
                return Ok(());
            }
            "dashboard" => {
                render_dashboard(bot, chat_id, msg_id, server_id, state).await?;
                return Ok(());
            }
            _ => {}
        }
    }
    render_servers_list(bot, chat_id, msg_id, user_id, state).await
}

async fn render_servers_list(
    bot: &Bot,
    chat_id: ChatId,
    msg_id: Option<MessageId>,
    user_id: i64,
    state: &BotState,
) -> ResponseResult<()> {
    let servers = state.core.list_servers().await.unwrap_or_default();
    let active_id = state
        .core
        .get_ui_state(user_id)
        .await
        .ok()
        .flatten()
        .and_then(|s| s.active_server_id);

    let mut rows = Vec::new();
    if let Some(ref url) = state.webapp_url {
        rows.push(vec![InlineKeyboardButton::web_app(
            "Открыть приложение",
            WebAppInfo { url: url.clone() },
        )]);
    }
    for server in &servers {
        let marker = if Some(server.id) == active_id {
            "● "
        } else {
            ""
        };
        rows.push(vec![InlineKeyboardButton::callback(
            format!("{marker}{} — {}", server.name, server.host),
            format!("srv:open:{}", server.id),
        )]);
    }
    rows.push(vec![InlineKeyboardButton::callback(
        "+ Добавить сервер",
        "srv:add",
    )]);

    let text = if servers.is_empty() {
        "<b>Серверы</b>\n\nСписок серверов пуст. Добавьте первый VPS по SSH, чтобы начать работу."
            .to_string()
    } else {
        "<b>Серверы</b>\n\nВыберите сервер для управления или добавьте новый:".to_string()
    };

    send_or_edit(bot, chat_id, msg_id, &text, InlineKeyboardMarkup::new(rows)).await
}

async fn render_dashboard(
    bot: &Bot,
    chat_id: ChatId,
    msg_id: Option<MessageId>,
    server_id: i64,
    state: &BotState,
) -> ResponseResult<()> {
    let Ok(server) = state.core.get_server(server_id).await else {
        return render_servers_list(bot, chat_id, msg_id, state.admin_id, state).await;
    };
    let protocols = state
        .core
        .list_server_protocols(server_id)
        .await
        .unwrap_or_default();
    let clients = state.core.list_clients(server_id).await.unwrap_or_default();

    let enabled_names: Vec<&str> = protocols
        .iter()
        .filter(|p| p.enabled)
        .map(|p| p.kind.title())
        .collect();
    let proto_line = if enabled_names.is_empty() {
        "не настроены".to_string()
    } else {
        enabled_names.join(", ")
    };

    let text = format!(
        "<b>{}</b>\nSSH: <code>{}@{}:{}</code>\nПротоколы: {}\nКлиентов: {}",
        html::escape(&server.name),
        html::escape(&server.username),
        html::escape(&server.host),
        server.port,
        html::escape(&proto_line),
        clients.len()
    );

    let mut rows = Vec::new();
    if let Some(ref url) = state.webapp_url {
        rows.push(vec![InlineKeyboardButton::web_app(
            "Открыть приложение",
            WebAppInfo { url: url.clone() },
        )]);
    }
    rows.extend(vec![
        vec![
            InlineKeyboardButton::callback("Протоколы", format!("proto:menu:{server_id}")),
            InlineKeyboardButton::callback("Клиенты и ключи", format!("cli:list:{server_id}")),
        ],
        vec![
            InlineKeyboardButton::callback("Сводка сервера", format!("mon:stats:{server_id}")),
            InlineKeyboardButton::callback("Порты", format!("mon:ports:{server_id}")),
        ],
        vec![InlineKeyboardButton::callback(
            "Перезапустить Xray",
            format!("mon:restart:{server_id}"),
        )],
        vec![
            InlineKeyboardButton::callback("Серверы", "srv:list"),
            InlineKeyboardButton::callback("Удалить сервер", format!("srv:del_ask:{server_id}")),
        ],
    ]);
    let kb = InlineKeyboardMarkup::new(rows);

    send_or_edit(bot, chat_id, msg_id, &text, kb).await
}

async fn render_protocols(
    bot: &Bot,
    chat_id: ChatId,
    msg_id: Option<MessageId>,
    server_id: i64,
    state: &BotState,
    notice: Option<&str>,
) -> ResponseResult<()> {
    let Ok(server) = state.core.get_server(server_id).await else {
        return render_servers_list(bot, chat_id, msg_id, state.admin_id, state).await;
    };
    let protocols = state
        .core
        .list_server_protocols(server_id)
        .await
        .unwrap_or_default();

    let mut rows = Vec::new();
    for proto in &protocols {
        let mark = if proto.enabled { "✅" } else { "⬜" };
        let transport = proto.kind.transport_proto().to_uppercase();
        rows.push(vec![InlineKeyboardButton::callback(
            format!(
                "{mark} {} ({transport} :{})",
                proto.kind.title(),
                proto.port
            ),
            format!("proto:toggle:{server_id}:{}", proto.kind.as_str()),
        )]);
    }
    rows.push(vec![InlineKeyboardButton::callback(
        "Назад к серверу",
        format!("srv:open:{server_id}"),
    )]);

    let mut text = format!(
        "<b>Протоколы — {}</b>\n\nНажмите на протокол, чтобы включить или отключить его на сервере. При первом включении Xray-core установится автоматически.",
        html::escape(&server.name)
    );
    if let Some(msg) = notice {
        text.push_str(&format!("\n\n<i>{}</i>", html::escape(msg)));
    }

    send_or_edit(bot, chat_id, msg_id, &text, InlineKeyboardMarkup::new(rows)).await
}

async fn render_clients_list(
    bot: &Bot,
    chat_id: ChatId,
    msg_id: Option<MessageId>,
    server_id: i64,
    state: &BotState,
) -> ResponseResult<()> {
    let Ok(server) = state.core.get_server(server_id).await else {
        return render_servers_list(bot, chat_id, msg_id, state.admin_id, state).await;
    };
    let clients = state.core.list_clients(server_id).await.unwrap_or_default();

    let mut rows = Vec::new();
    for client in &clients {
        rows.push(vec![InlineKeyboardButton::callback(
            client.name.clone(),
            format!("cli:view:{server_id}:{}", client.id),
        )]);
    }
    rows.push(vec![InlineKeyboardButton::callback(
        "+ Добавить клиента",
        format!("cli:add:{server_id}"),
    )]);
    rows.push(vec![InlineKeyboardButton::callback(
        "Назад к серверу",
        format!("srv:open:{server_id}"),
    )]);

    let text = if clients.is_empty() {
        format!(
            "<b>Клиенты — {}</b>\n\nКлиентов пока нет. Добавьте первого клиента — ключ сразу заработает на всех включённых протоколах.",
            html::escape(&server.name)
        )
    } else {
        format!(
            "<b>Клиенты — {}</b>\n\nВыберите клиента для получения ссылок и QR-кодов:",
            html::escape(&server.name)
        )
    };

    send_or_edit(bot, chat_id, msg_id, &text, InlineKeyboardMarkup::new(rows)).await
}

async fn render_client_card(
    bot: &Bot,
    chat_id: ChatId,
    msg_id: Option<MessageId>,
    server_id: i64,
    client_id: i64,
    state: &BotState,
) -> ResponseResult<()> {
    let Ok((server, client, links)) = state
        .core
        .build_links_for_client(server_id, client_id)
        .await
    else {
        return render_clients_list(bot, chat_id, msg_id, server_id, state).await;
    };

    let mut rows = Vec::new();
    if !links.is_empty() {
        rows.push(vec![
            InlineKeyboardButton::callback(
                "Все ссылки",
                format!("cli:all_text:{server_id}:{client_id}"),
            ),
            InlineKeyboardButton::callback(
                "Все QR-коды",
                format!("cli:all_qr:{server_id}:{client_id}"),
            ),
        ]);
        for link in &links {
            rows.push(vec![InlineKeyboardButton::callback(
                format!("QR + ссылка: {}", link.protocol.title()),
                format!("cli:one:{server_id}:{client_id}:{}", link.protocol.as_str()),
            )]);
        }
        rows.push(vec![InlineKeyboardButton::switch_inline_query(
            "Отправить в чат",
            client.name.clone(),
        )]);
    }
    rows.push(vec![
        InlineKeyboardButton::callback("К клиентам", format!("cli:list:{server_id}")),
        InlineKeyboardButton::callback(
            "Удалить клиента",
            format!("cli:del_ask:{server_id}:{client_id}"),
        ),
    ]);

    let body = if links.is_empty() {
        format!(
            "<b>Клиент: {}</b> ({})\n\nНа сервере пока нет включённых протоколов. Включите хотя бы один протокол, чтобы получить ссылки и QR-коды.",
            html::escape(&client.name),
            html::escape(&server.name)
        )
    } else {
        format!(
            "<b>Клиент: {}</b> ({})\nДоступно протоколов: {}\n\nВыберите выдачу по одному протоколу, все сразу или нажмите «Отправить в чат».",
            html::escape(&client.name),
            html::escape(&server.name),
            links.len()
        )
    };

    send_or_edit(bot, chat_id, msg_id, &body, InlineKeyboardMarkup::new(rows)).await
}

async fn send_all_links_text(
    bot: &Bot,
    chat_id: ChatId,
    server_id: i64,
    client_id: i64,
    state: &BotState,
) -> ResponseResult<()> {
    let Ok((server, client, links)) = state
        .core
        .build_links_for_client(server_id, client_id)
        .await
    else {
        return Ok(());
    };
    if links.is_empty() {
        bot.send_message(chat_id, "На сервере нет включённых протоколов.")
            .await?;
        return Ok(());
    }

    let mut message = format!(
        "<b>Ключи — {} ({})</b>\n",
        html::escape(&client.name),
        html::escape(&server.name)
    );
    for link in &links {
        message.push_str(&format!(
            "\n<b>{}</b>\n<code>{}</code>\n",
            html::escape(link.protocol.title()),
            html::escape(&link.uri)
        ));
    }

    bot.send_message(chat_id, message)
        .parse_mode(ParseMode::Html)
        .await?;
    Ok(())
}

async fn send_all_qr_codes(
    bot: &Bot,
    chat_id: ChatId,
    server_id: i64,
    client_id: i64,
    state: &BotState,
) -> ResponseResult<()> {
    let Ok((_server, _client, links)) = state
        .core
        .build_links_for_client(server_id, client_id)
        .await
    else {
        return Ok(());
    };
    for link in links {
        send_qr_photo(bot, chat_id, &link.label, &link.uri).await?;
    }
    Ok(())
}

async fn send_single_protocol_qr(
    bot: &Bot,
    chat_id: ChatId,
    server_id: i64,
    client_id: i64,
    kind: ProtocolKind,
    state: &BotState,
) -> ResponseResult<()> {
    let Ok((_server, _client, links)) = state
        .core
        .build_links_for_client(server_id, client_id)
        .await
    else {
        return Ok(());
    };
    if let Some(link) = links.into_iter().find(|l| l.protocol == kind) {
        send_qr_photo(bot, chat_id, &link.label, &link.uri).await?;
    }
    Ok(())
}

async fn send_qr_photo(bot: &Bot, chat_id: ChatId, label: &str, uri: &str) -> ResponseResult<()> {
    match render_qr_png(uri) {
        Ok(png_bytes) => {
            let caption = format!(
                "<b>{}</b>\n<code>{}</code>",
                html::escape(label),
                html::escape(uri)
            );
            let photo = InputFile::memory(png_bytes).file_name("vpn-qr.png");
            bot.send_photo(chat_id, photo)
                .caption(caption)
                .parse_mode(ParseMode::Html)
                .await?;
        }
        Err(err) => {
            bot.send_message(chat_id, format!("Не удалось создать QR-код: {}", err))
                .await?;
        }
    }
    Ok(())
}

async fn send_or_edit(
    bot: &Bot,
    chat_id: ChatId,
    msg_id: Option<MessageId>,
    text: &str,
    keyboard: InlineKeyboardMarkup,
) -> ResponseResult<()> {
    if let Some(id) = msg_id
        && bot
            .edit_message_text(chat_id, id, text)
            .parse_mode(ParseMode::Html)
            .reply_markup(keyboard.clone())
            .await
            .is_ok()
    {
        return Ok(());
    }
    bot.send_message(chat_id, text)
        .parse_mode(ParseMode::Html)
        .reply_markup(keyboard)
        .await?;
    Ok(())
}

fn cancel_keyboard() -> InlineKeyboardMarkup {
    InlineKeyboardMarkup::new(vec![vec![InlineKeyboardButton::callback(
        "Отмена",
        "cancel",
    )]])
}

fn servers_back_keyboard() -> InlineKeyboardMarkup {
    InlineKeyboardMarkup::new(vec![vec![InlineKeyboardButton::callback(
        "К серверам",
        "srv:list",
    )]])
}

fn format_ports_report(
    server_name: &str,
    ports: &[ListeningPort],
    protocols: &[crate::core::ProtocolStatusView],
) -> String {
    let mut out = format!("<b>Порты — {}</b>\n", html::escape(server_name));

    let enabled: Vec<_> = protocols.iter().filter(|p| p.enabled).collect();
    if !enabled.is_empty() {
        out.push_str("\n<b>Проверка протоколов Xray:</b>\n");
        for proto in enabled {
            let listening = ports.iter().any(|item| {
                item.port == proto.port && item.protocol.starts_with(proto.kind.transport_proto())
            });
            let state = if listening {
                "слушает"
            } else {
                "не слушает"
            };
            out.push_str(&format!(
                "• {} ({} :{}) — {}\n",
                html::escape(proto.kind.title()),
                proto.kind.transport_proto().to_uppercase(),
                proto.port,
                state
            ));
        }
    }

    out.push_str("\n<b>Открытые порты на сервере:</b>\n<pre>");
    if ports.is_empty() {
        out.push_str("нет данных");
    } else {
        for item in ports.iter().take(25) {
            out.push_str(&format!(
                "{:<4} {:>5}  {} ({})\n",
                html::escape(&item.protocol.to_uppercase()),
                item.port,
                html::escape(&item.address),
                html::escape(&item.process)
            ));
        }
    }
    out.push_str("</pre>");
    out
}

pub fn parse_ssh_endpoint(raw: &str) -> Option<(String, String, u16)> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.contains(char::is_whitespace) {
        return None;
    }

    let (username, host_port) = match trimmed.split_once('@') {
        Some((user, rest)) => {
            if user.is_empty() || rest.is_empty() {
                return None;
            }
            (user.to_string(), rest)
        }
        None => ("root".to_string(), trimmed),
    };

    if let Some(rest) = host_port.strip_prefix('[') {
        let (host, tail) = rest.split_once(']')?;
        if host.is_empty() {
            return None;
        }
        let port = if tail.is_empty() {
            22
        } else {
            let port_str = tail.strip_prefix(':')?;
            port_str.parse::<u16>().ok().filter(|&p| p > 0)?
        };
        return Some((username, host.to_string(), port));
    }

    let colon_count = host_port.chars().filter(|&c| c == ':').count();
    if colon_count == 1 {
        let (host, port_str) = host_port.split_once(':')?;
        if host.is_empty() {
            return None;
        }
        let port = port_str.parse::<u16>().ok().filter(|&p| p > 0)?;
        return Some((username, host.to_string(), port));
    }

    Some((username, host_port.to_string(), 22))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_valid_ssh_endpoints() {
        assert_eq!(
            parse_ssh_endpoint("198.51.100.10"),
            Some(("root".into(), "198.51.100.10".into(), 22))
        );
        assert_eq!(
            parse_ssh_endpoint("198.51.100.10:2222"),
            Some(("root".into(), "198.51.100.10".into(), 2222))
        );
        assert_eq!(
            parse_ssh_endpoint("ubuntu@example.com:2200"),
            Some(("ubuntu".into(), "example.com".into(), 2200))
        );
        assert_eq!(
            parse_ssh_endpoint("root@[2001:db8::1]:2222"),
            Some(("root".into(), "2001:db8::1".into(), 2222))
        );
    }

    #[test]
    fn rejects_invalid_ssh_endpoints() {
        assert_eq!(parse_ssh_endpoint(""), None);
        assert_eq!(parse_ssh_endpoint("root@"), None);
        assert_eq!(parse_ssh_endpoint("198.51.100.10:0"), None);
        assert_eq!(parse_ssh_endpoint("198.51.100.10:abc"), None);
        assert_eq!(parse_ssh_endpoint("host with space"), None);
    }
}
