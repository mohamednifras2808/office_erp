import { newId, type QueryExecutor } from "./db/client";

const SENSITIVE_KEYS = new Set([
  "aadhaar",
  "bankAccount",
  "password",
  "passwordHash",
  "token",
  "tokenHash",
  "privateKey",
  "secret",
]);

export function redactObject(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map(redactObject);
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = redactObject(v);
      }
    }
    return out;
  }
  return value;
}

export function logStructured(
  level: "info" | "warn" | "error",
  event: string,
  meta: Record<string, unknown> = {}
): void {
  const payload = {
    level,
    event,
    timestamp: new Date().toISOString(),
    ...((redactObject(meta) as Record<string, unknown>) ?? {}),
  };
  if (level === "error") {
    console.error(JSON.stringify(payload));
  } else if (level === "warn") {
    console.warn(JSON.stringify(payload));
  } else {
    console.info(JSON.stringify(payload));
  }
}

export interface AuditInput {
  entityType: string;
  entityId: string;
  action: string;
  reason?: string | null;
  beforeJson?: unknown;
  afterJson?: unknown;
  actorId?: string | null;
  actorName: string;
  ipAddress?: string | null;
}

export async function recordAuditEvent(
  db: QueryExecutor,
  input: AuditInput
): Promise<string> {
  const id = newId();
  await db.query(
    `INSERT INTO "AuditEvent" (
      "id", "entityType", "entityId", "action", "reason",
      "beforeJson", "afterJson", "actorId", "actorName", "ipAddress", "createdAt"
    ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9, $10, NOW())`,
    [
      id,
      input.entityType,
      input.entityId,
      input.action,
      input.reason ?? null,
      input.beforeJson !== undefined ? JSON.stringify(redactObject(input.beforeJson)) : null,
      input.afterJson !== undefined ? JSON.stringify(redactObject(input.afterJson)) : null,
      input.actorId ?? null,
      input.actorName,
      input.ipAddress ?? null,
    ]
  );
  return id;
}
