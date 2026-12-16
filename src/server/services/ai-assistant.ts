import { getDb } from "../db/client";
import type { AuthUser } from "../auth";
import { AppError } from "../errors";
import { roundMoney } from "@/lib/money";

interface AssistantContext {
  generatedAt: string;
  userRole: AuthUser["role"];
  employees: Array<{
    employeeCode: string;
    name: string;
    role: string;
    status: string;
    site: string | null;
  }>;
  employeeSummary: Array<{ role: string; status: string; count: number }>;
  clients: Array<{ name: string; status: string; sites: number }>;
  payroll?: Array<{ periodMonth: string; status: string; netTotal: string; paidTotal: string }>;
  clientReceivables?: Array<{ clientName: string; total: string; received: string; pending: string }>;
}

async function buildAssistantContext(actor: AuthUser): Promise<AssistantContext> {
  const db = await getDb();
  const employeeRes = await db.query<Record<string, unknown>>(
    `SELECT e."employeeCode", e."name", e."classification", e."status", s."name" AS "siteName"
     FROM "Employee" e
     LEFT JOIN "Site" s ON s."id" = e."siteId"
     WHERE e."deletedAt" IS NULL
     ORDER BY e."name" ASC
     LIMIT 200`
  );
  const summaryRes = await db.query<{ role: string; status: string; count: string }>(
    `SELECT "classification"::text AS "role", "status"::text AS "status", COUNT(*)::text AS "count"
     FROM "Employee" WHERE "deletedAt" IS NULL
     GROUP BY "classification", "status" ORDER BY "classification", "status"`
  );
  const clientRes = await db.query<Record<string, unknown>>(
    `SELECT c."name", c."status"::text AS "status",
            COUNT(s."id")::int AS "sites"
     FROM "Client" c
     LEFT JOIN "Site" s ON s."clientId" = c."id" AND s."deletedAt" IS NULL
     WHERE c."deletedAt" IS NULL
     GROUP BY c."id" ORDER BY c."name" ASC LIMIT 100`
  );

  const context: AssistantContext = {
    generatedAt: new Date().toISOString(),
    userRole: actor.role,
    employees: employeeRes.rows.map((row) => ({
      employeeCode: String(row.employeeCode),
      name: String(row.name),
      role: String(row.classification),
      status: String(row.status),
      site: row.siteName ? String(row.siteName) : null,
    })),
    employeeSummary: summaryRes.rows.map((row) => ({
      role: row.role,
      status: row.status,
      count: Number(row.count),
    })),
    clients: clientRes.rows.map((row) => ({
      name: String(row.name),
      status: String(row.status),
      sites: Number(row.sites),
    })),
  };

  if (actor.role === "PAYROLL" || actor.role === "APPROVER") {
    const payrollRes = await db.query<Record<string, unknown>>(
      `SELECT pr."periodMonth", pr."status"::text AS "status", pr."netTotal"::text AS "netTotal",
              COALESCE(SUM(pl."paidAmount"), 0)::text AS "paidTotal"
       FROM "PayrollRun" pr
       LEFT JOIN "PayrollLine" pl ON pl."payrollRunId" = pr."id"
       GROUP BY pr."id" ORDER BY pr."periodMonth" DESC, pr."version" DESC LIMIT 12`
    );
    context.payroll = payrollRes.rows.map((row) => ({
      periodMonth: String(row.periodMonth),
      status: String(row.status),
      netTotal: roundMoney(String(row.netTotal)),
      paidTotal: roundMoney(String(row.paidTotal)),
    }));

    const receivableRes = await db.query<Record<string, unknown>>(
      `SELECT c."name" AS "clientName",
              COALESCE(SUM(i."totalAmount"), 0)::text AS "total",
              COALESCE(SUM(i."paidAmount"), 0)::text AS "received"
       FROM "Client" c
       LEFT JOIN "ClientInvoice" i ON i."clientId" = c."id"
       WHERE c."deletedAt" IS NULL
       GROUP BY c."id" ORDER BY c."name" ASC LIMIT 100`
    );
    context.clientReceivables = receivableRes.rows.map((row) => {
      const total = roundMoney(String(row.total));
      const received = roundMoney(String(row.received));
      return {
        clientName: String(row.clientName),
        total,
        received,
        pending: roundMoney(Math.max(0, Number(total) - Number(received)).toFixed(2)),
      };
    });
  }

  return context;
}

function extractGeminiOutputText(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const response = payload as { candidates?: unknown };
  if (!Array.isArray(response.candidates)) return "";
  const first = response.candidates[0];
  if (!first || typeof first !== "object") return "";
  const content = (first as { content?: unknown }).content;
  if (!content || typeof content !== "object") return "";
  const parts = (content as { parts?: unknown }).parts;
  if (!Array.isArray(parts)) return "";
  return parts
    .flatMap((part) => {
      if (!part || typeof part !== "object") return [];
      const text = (part as { text?: unknown }).text;
      return typeof text === "string" ? [text] : [];
    })
    .join("\n")
    .trim();
}

export async function answerAssistantQuestion(question: string, actor: AuthUser): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new AppError("CONFLICT", "The AI assistant is not configured yet. Add GEMINI_API_KEY in Railway Variables.", 503);
  }

  const context = await buildAssistantContext(actor);
  const model = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
  const systemPrompt = `You are the Cordial Security ERP assistant. Answer only from the supplied ERP context. Never invent records, totals, or dates. If the context does not contain enough information, say so. Keep answers concise and practical. The current operator role is ${actor.role}. Do not reveal sensitive personal identifiers or secrets. Format money as INR when appropriate.`;
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
    method: "POST",
    headers: {
      "x-goog-api-key": apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{
        role: "user",
        parts: [{ text: `Question: ${question}\n\nERP context:\n${JSON.stringify(context)}` }],
      }],
      generationConfig: { maxOutputTokens: 600 },
    }),
    cache: "no-store",
    }
  );

  if (!response.ok) {
    const providerError = await response.text();
    console.error(JSON.stringify({
      level: "error",
      event: "gemini_provider_error",
      status: response.status,
      details: providerError.slice(0, 500),
      timestamp: new Date().toISOString(),
    }));
    throw new AppError("INTERNAL_ERROR", "The AI assistant is temporarily unavailable. Please try again.", 502);
  }

  const answer = extractGeminiOutputText(await response.json());
  if (!answer) {
    throw new AppError("INTERNAL_ERROR", "The AI assistant returned an empty response. Please try again.", 502);
  }
  return answer;
}
