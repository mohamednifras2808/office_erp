import { getDb } from "@/server/db/client";
import { errorResponse, jsonNoStore } from "@/server/errors";

export async function GET() {
  try {
    const db = await getDb();
    await db.query(`SELECT 1 AS "ok"`);
    return jsonNoStore({ status: "ok", timestamp: new Date().toISOString() });
  } catch (err) {
    const response = errorResponse(err, 503);
    response.headers.set("Retry-After", "30");
    return response;
  }
}
