import { NextRequest } from "next/server";
import { getDb } from "@/server/db/client";
import { createSession, getSessionCookieOptions, verifyPassword, type OperatorRole } from "@/server/auth";
import { AppError, errorResponse, jsonNoStore } from "@/server/errors";
import { enforceRateLimit, RATE_LIMITS } from "@/server/rate-limit";
import { recordAuditEvent } from "@/server/audit";
import { getClientIp } from "@/server/http";
import { loginSchema } from "@/lib/validation";

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req) ?? "unknown";
    enforceRateLimit(`login:ip:${ip}`, RATE_LIMITS.loginIp);

    const body = await req.json();
    const parsed = loginSchema.parse(body);

    enforceRateLimit(`login:acct:${parsed.username.toLowerCase()}`, RATE_LIMITS.loginAccount);

    const db = await getDb();
    const res = await db.query<{
      id: string;
      username: string;
      operatorName: string;
      email: string | null;
      passwordHash: string;
      role: OperatorRole;
      isActive: boolean;
    }>(
      `SELECT "id", "username", "operatorName", "email", "passwordHash", "role", "isActive"
       FROM "User" WHERE LOWER("username") = LOWER($1)`,
      [parsed.username]
    );

    const user = res.rows[0];
    if (!user || !user.isActive || !verifyPassword(parsed.password, user.passwordHash)) {
      throw new AppError("UNAUTHORIZED", "Invalid username or password", 401);
    }

    const { token, expiresAt } = await createSession(
      user.id,
      ip,
      req.headers.get("user-agent")
    );

    await recordAuditEvent(db, {
      entityType: "Session",
      entityId: user.id,
      action: "LOGIN",
      actorId: user.id,
      actorName: user.operatorName,
      ipAddress: ip,
    });

    const response = jsonNoStore({
      user: {
        id: user.id,
        username: user.username,
        operatorName: user.operatorName,
        email: user.email,
        role: user.role,
      },
    });
    response.cookies.set(getSessionCookieOptions(expiresAt).name, token, getSessionCookieOptions(expiresAt));
    return response;
  } catch (err) {
    return errorResponse(err);
  }
}
