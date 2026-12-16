interface TelegramHaptic {
  impactOccurred: (style: "light" | "medium" | "heavy" | "rigid" | "soft") => void;
  notificationOccurred: (type: "error" | "success" | "warning") => void;
  selectionChanged: () => void;
}

interface ServerlessError {
  message?: string;
  type?: string;
  parameters?: Record<string, unknown>;
}

interface TelegramServerlessBridge {
  call: (
    endpoint: string,
    params: Record<string, unknown>,
    callback: (err: ServerlessError | null, result?: unknown) => void,
  ) => void;
}

interface TelegramWebAppInstance {
  initData: string;
  ready: () => void;
  expand: () => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  switchInlineQuery?: (query: string, chooseChatTypes?: string[]) => void;
  HapticFeedback?: TelegramHaptic;
  Serverless?: TelegramServerlessBridge;
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramWebAppInstance;
    };
  }
}

export function getTelegramWebApp(): TelegramWebAppInstance | null {
  return window.Telegram?.WebApp ?? null;
}

export function initTelegramApp(): void {
  const tg = getTelegramWebApp();
  if (!tg) {
    return;
  }
  tg.ready();
  tg.expand();
  tg.setHeaderColor?.("#000000");
  tg.setBackgroundColor?.("#000000");
}

export function callServerless<T>(
  endpoint: string,
  params: Record<string, unknown> = {},
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const serverless = getTelegramWebApp()?.Serverless;
    if (!serverless || typeof serverless.call !== "function") {
      reject(new Error("Откройте приложение внутри Telegram через @syilo_bot."));
      return;
    }
    serverless.call(endpoint, params, (err, result) => {
      if (err) {
        reject(new Error(err.message || "Ошибка запроса к серверу Telegram."));
        return;
      }
      resolve(result as T);
    });
  });
}

export function hapticImpact(style: "light" | "medium" | "heavy" = "light"): void {
  getTelegramWebApp()?.HapticFeedback?.impactOccurred(style);
}

export function hapticNotify(type: "success" | "error" | "warning"): void {
  getTelegramWebApp()?.HapticFeedback?.notificationOccurred(type);
}

export function hapticSelect(): void {
  getTelegramWebApp()?.HapticFeedback?.selectionChanged();
}

export function shareInlineQuery(query: string): boolean {
  const tg = getTelegramWebApp();
  if (tg?.switchInlineQuery) {
    tg.switchInlineQuery(query, ["users", "groups", "channels"]);
    return true;
  }
  return false;
}
