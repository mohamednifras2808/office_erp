import { NextRequest } from "next/server";
import { requireUser } from "@/server/auth";
import { getDb } from "@/server/db/client";
import { errorResponse, jsonNoStore } from "@/server/errors";

export async function GET(req: NextRequest) {
  try {
    await requireUser();
    const db = await getDb();
    const entityType = req.nextUrl.searchParams.get("entityType");
    const limit = Math.min(100, Math.max(1, Number(req.nextUrl.searchParams.get("limit") ?? 40)));

    const res = entityType
      ? await db.query<Record<string, unknown>>(
          `SELECT * FROM "AuditEvent" WHERE "entityType" = $1 ORDER BY "createdAt" DESC LIMIT $2`,
          [entityType, limit]
        )
      : await db.query<Record<string, unknown>>(
          `SELECT * FROM "AuditEvent" ORDER BY "createdAt" DESC LIMIT $1`,
          [limit]
        );

    return jsonNoStore({ events: res.rows });
  } catch (err) {
    return errorResponse(err);
  }
}
