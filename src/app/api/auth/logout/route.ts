import { cookies } from "next/headers";
import { revokeSessionByToken, SESSION_COOKIE_NAME } from "@/server/auth";
import { errorResponse, jsonNoStore } from "@/server/errors";

export async function POST() {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (token) {
      await revokeSessionByToken(token);
    }
    const response = jsonNoStore({ ok: true });
    response.cookies.delete(SESSION_COOKIE_NAME);
    return response;
  } catch (err) {
    return errorResponse(err);
  }
}
