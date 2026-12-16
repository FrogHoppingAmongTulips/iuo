interface TelegramHaptic {
  impactOccurred: (style: "light" | "medium" | "heavy" | "rigid" | "soft") => void;
  notificationOccurred: (type: "error" | "success" | "warning") => void;
  selectionChanged: () => void;
}

interface TelegramWebAppInstance {
  initData: string;
  ready: () => void;
  expand: () => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  switchInlineQuery?: (query: string, chooseChatTypes?: string[]) => void;
  HapticFeedback?: TelegramHaptic;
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

export function getInitData(): string {
  return getTelegramWebApp()?.initData ?? "";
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
