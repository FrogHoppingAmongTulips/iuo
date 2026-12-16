pub mod handlers;
pub mod inline;

use crate::core::AppCore;
use std::collections::HashMap;
use std::sync::Arc;
use teloxide::payloads::SetChatMenuButtonSetters;
use teloxide::prelude::*;
use teloxide::types::{MenuButton, WebAppInfo};
use tokio::sync::Mutex;
use url::Url;

#[derive(Debug, Clone)]
pub enum PendingInput {
    ServerName,
    ServerEndpoint {
        name: String,
    },
    ServerPassword {
        name: String,
        host: String,
        port: u16,
        username: String,
    },
    ClientName {
        server_id: i64,
    },
}

pub struct BotState {
    pub core: AppCore,
    pub admin_id: i64,
    pub webapp_url: Option<Url>,
    pub pending: Mutex<HashMap<i64, PendingInput>>,
}

impl BotState {
    pub fn new(core: AppCore, admin_id: i64, webapp_url: Option<Url>) -> Self {
        Self {
            core,
            admin_id,
            webapp_url,
            pending: Mutex::new(HashMap::new()),
        }
    }

    pub fn is_admin(&self, user_id: UserId) -> bool {
        user_id.0 as i64 == self.admin_id
    }

    pub async fn set_pending(&self, user_id: i64, input: PendingInput) {
        self.pending.lock().await.insert(user_id, input);
    }

    pub async fn take_pending(&self, user_id: i64) -> Option<PendingInput> {
        self.pending.lock().await.remove(&user_id)
    }

    pub async fn clear_pending(&self, user_id: i64) {
        self.pending.lock().await.remove(&user_id);
    }
}

pub async fn run_bot(token: String, core: AppCore, admin_id: i64, webapp_url: Option<String>) {
    let bot = Bot::new(token);
    let parsed_url = webapp_url.and_then(|raw| Url::parse(&raw).ok());

    if let Some(ref url) = parsed_url {
        let menu_button = MenuButton::WebApp {
            text: "Панель".to_string(),
            web_app: WebAppInfo { url: url.clone() },
        };
        if let Err(err) = bot.set_chat_menu_button().menu_button(menu_button).await {
            tracing::warn!(error = %err, "не удалось обновить кнопку меню Mini App");
        }
    }

    let state = Arc::new(BotState::new(core, admin_id, parsed_url));

    let handler = dptree::entry()
        .branch(Update::filter_message().endpoint(handlers::handle_message))
        .branch(Update::filter_callback_query().endpoint(handlers::handle_callback))
        .branch(Update::filter_inline_query().endpoint(inline::handle_inline_query));

    Dispatcher::builder(bot, handler)
        .dependencies(dptree::deps![state])
        .enable_ctrlc_handler()
        .build()
        .dispatch()
        .await;
}
