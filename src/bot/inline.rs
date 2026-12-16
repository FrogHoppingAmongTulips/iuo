use crate::bot::BotState;
use std::sync::Arc;
use teloxide::payloads::AnswerInlineQuerySetters;
use teloxide::prelude::*;
use teloxide::types::{
    InlineQueryResult, InlineQueryResultArticle, InputMessageContent, InputMessageContentText,
    ParseMode,
};
use teloxide::utils::html;

pub async fn handle_inline_query(
    bot: Bot,
    q: InlineQuery,
    state: Arc<BotState>,
) -> ResponseResult<()> {
    if !state.is_admin(q.from.id) {
        let _ = bot
            .answer_inline_query(q.id, Vec::<InlineQueryResult>::new())
            .is_personal(true)
            .cache_time(1)
            .await;
        return Ok(());
    }

    let entries = state
        .core
        .search_inline_clients(&q.query)
        .await
        .unwrap_or_default();

    let mut results: Vec<InlineQueryResult> = Vec::new();

    for entry in entries {
        if entry.links.len() > 1 {
            let mut body = format!(
                "<b>VPN — {} ({})</b>\n",
                html::escape(&entry.client.name),
                html::escape(&entry.server.name)
            );
            for link in &entry.links {
                body.push_str(&format!(
                    "\n<b>{}</b>\n<code>{}</code>\n",
                    html::escape(link.protocol.title()),
                    html::escape(&link.uri)
                ));
            }
            let content = InputMessageContentText::new(body).parse_mode(ParseMode::Html);
            let article = InlineQueryResultArticle::new(
                format!("all-{}-{}", entry.server.id, entry.client.id),
                format!(
                    "Все протоколы — {} ({})",
                    entry.client.name, entry.server.name
                ),
                InputMessageContent::Text(content),
            )
            .description(format!("Протоколов: {}", entry.links.len()));
            results.push(article.into());
        }

        for link in &entry.links {
            let body = format!(
                "<b>{} — {} ({})</b>\n<code>{}</code>",
                html::escape(link.protocol.title()),
                html::escape(&entry.client.name),
                html::escape(&entry.server.name),
                html::escape(&link.uri)
            );
            let content = InputMessageContentText::new(body).parse_mode(ParseMode::Html);
            let article = InlineQueryResultArticle::new(
                format!(
                    "one-{}-{}-{}",
                    entry.server.id,
                    entry.client.id,
                    link.protocol.as_str()
                ),
                format!(
                    "{} — {} ({})",
                    link.protocol.title(),
                    entry.client.name,
                    entry.server.name
                ),
                InputMessageContent::Text(content),
            )
            .description(entry.server.host.clone());
            results.push(article.into());
            if results.len() >= 45 {
                break;
            }
        }

        if results.len() >= 45 {
            break;
        }
    }

    bot.answer_inline_query(q.id, results)
        .is_personal(true)
        .cache_time(1)
        .await?;

    Ok(())
}
