import { NextRequest } from "next/server";
import { requireUser } from "@/server/auth";
import { errorResponse, jsonNoStore } from "@/server/errors";
import { enforceRateLimit, RATE_LIMITS } from "@/server/rate-limit";
import { answerAssistantQuestion } from "@/server/services/ai-assistant";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const actor = await requireUser();
    enforceRateLimit(`ai:user:${actor.id}`, RATE_LIMITS.aiAssistant);
    const body = await req.json();
    const question = typeof body?.question === "string" ? body.question.trim() : "";
    if (!question || question.length > 500) {
      return jsonNoStore({ error: { code: "VALIDATION_ERROR", message: "Enter a question up to 500 characters." } }, 400);
    }
    const answer = await answerAssistantQuestion(question, actor);
    return jsonNoStore({ answer });
  } catch (err) {
    return errorResponse(err);
  }
}
