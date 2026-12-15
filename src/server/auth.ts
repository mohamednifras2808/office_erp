import crypto from "crypto";
import { cookies } from "next/headers";
import { getDb, newId } from "./db/client";
import { AppError } from "./errors";
export { hashPassword, verifyPassword } from "./password";

export type OperatorRole = "ATTENDANCE" | "PAYROLL" | "APPROVER";

export interface AuthUser {
  id: string;
  username: string;
  operatorName: string;
  email: string | null;
  role: OperatorRole;
}

export const SESSION_COOKIE_NAME = "cordial_session";
const SESSION_TTL_HOURS = 12;

export function hashSessionToken(token: string): string {
  const secret = process.env.SESSION_SECRET || "dev-only-session-secret-change-me";
  return crypto.createHmac("sha256", secret).update(token).digest("hex");
}

export async function createSession(
  userId: string,
  ipAddress?: string | null,
  userAgent?: string | null
): Promise<{ token: string; expiresAt: Date }> {
  const db = await getDb();
  const token = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_HOURS * 60 * 60 * 1000);

  await db.query(
    `INSERT INTO "Session" ("id", "tokenHash", "userId", "expiresAt", "ipAddress", "userAgent")
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [newId(), tokenHash, userId, expiresAt.toISOString(), ipAddress ?? null, userAgent ?? null]
  );

  return { token, expiresAt };
}

export async function revokeSessionByToken(token: string): Promise<void> {
  const db = await getDb();
  const tokenHash = hashSessionToken(token);
  await db.query(`DELETE FROM "Session" WHERE "tokenHash" = $1`, [tokenHash]);
}

export async function getUserFromToken(token: string | undefined | null): Promise<AuthUser | null> {
  if (!token) return null;
  const db = await getDb();
  const tokenHash = hashSessionToken(token);
  const res = await db.query<{
    id: string;
    username: string;
    operatorName: string;
    email: string | null;
    role: OperatorRole;
    isActive: boolean;
    expiresAt: string | Date;
  }>(
    `SELECT u."id", u."username", u."operatorName", u."email", u."role", u."isActive", s."expiresAt"
     FROM "Session" s
     JOIN "User" u ON u."id" = s."userId"
     WHERE s."tokenHash" = $1 AND s."expiresAt" > NOW()`,
    [tokenHash]
  );

  const row = res.rows[0];
  if (!row || !row.isActive) return null;
  return {
    id: row.id,
    username: row.username,
    operatorName: row.operatorName,
    email: row.email,
    role: row.role,
  };
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  return getUserFromToken(token);
}

export async function requireUser(): Promise<AuthUser> {
  const user = await getCurrentUser();
  if (!user) {
    throw new AppError("UNAUTHORIZED", "Authentication required", 401);
  }
  return user;
}

export async function requireRole(allowedRoles: OperatorRole[]): Promise<AuthUser> {
  const user = await requireUser();
  if (!allowedRoles.includes(user.role)) {
    throw new AppError(
      "FORBIDDEN",
      `This action requires one of the following permissions: ${allowedRoles.join(", ")}`,
      403
    );
  }
  return user;
}

export function canViewSensitive(role: OperatorRole): boolean {
  return role === "APPROVER";
}

export function getSessionCookieOptions(expiresAt: Date) {
  return {
    name: SESSION_COOKIE_NAME,
    httpOnly: true,
    sameSite: "lax" as const,
    secure:
      process.env.NODE_ENV === "production" &&
      process.env.ALLOW_INSECURE_LOCAL_HTTP !== "true",
    path: "/",
    expires: expiresAt,
  };
}
