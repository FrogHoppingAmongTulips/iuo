import { EndpointError, kv } from "sdk";

const ADMIN_KEY = "admin_id";

export async function claimOrGetAdminId(userId) {
  let adminId = await kv.get(ADMIN_KEY, { consistent: true });
  if (adminId === null && typeof userId === "number" && userId > 0) {
    await kv.add(ADMIN_KEY, userId);
    adminId = await kv.get(ADMIN_KEY, { consistent: true });
  }
  return adminId;
}

export async function isAdminUser(user) {
  if (!user || typeof user.id !== "number" || user.id <= 0) {
    return false;
  }
  const adminId = await claimOrGetAdminId(user.id);
  return adminId === user.id;
}

export async function requireAdmin(ctx) {
  const user = ctx?.initData?.user;
  if (!user || typeof user.id !== "number" || user.id <= 0) {
    throw new EndpointError("Отсутствуют данные пользователя Telegram.", {
      code: "UNAUTHORIZED",
    });
  }
  const allowed = await isAdminUser(user);
  if (!allowed) {
    throw new EndpointError("Доступ к панели разрешён только владельцу бота.", {
      code: "FORBIDDEN",
    });
  }
  return user;
}
