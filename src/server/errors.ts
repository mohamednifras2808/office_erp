import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { ZodError } from "zod";

export type ErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "INTERNAL_ERROR";

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly status: number;
  public readonly fieldErrors?: Record<string, string[]>;

  constructor(
    code: ErrorCode,
    message: string,
    status = 400,
    fieldErrors?: Record<string, string[]>
  ) {
    super(message);
    this.name = "AppError";
    Object.setPrototypeOf(this, new.target.prototype);
    this.code = code;
    this.status = status;
    this.fieldErrors = fieldErrors;
  }
}

type DatabaseError = Error & { code?: string; constraint?: string };

function isDatabaseError(err: unknown): err is DatabaseError {
  return err instanceof Error && typeof (err as DatabaseError).code === "string";
}

function normalizeUnknownError(err: unknown): AppError | null {
  if (err instanceof SyntaxError) {
    return new AppError(
      "VALIDATION_ERROR",
      "The request body is not valid JSON",
      400
    );
  }

  if (isDatabaseError(err)) {
    switch (err.code) {
      case "23505":
        return new AppError(
          "CONFLICT",
          "This record already exists. Check the identifying values and try again.",
          409
        );
      case "23503":
        return new AppError(
          "CONFLICT",
          "This record cannot be changed because it is used by another record.",
          409
        );
      case "23514":
      case "22P02":
        return new AppError(
          "VALIDATION_ERROR",
          "One or more values are invalid. Check the form and try again.",
          400
        );
    }
  }

  return null;
}

export function zodToFieldErrors(err: ZodError): Record<string, string[]> {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of err.issues) {
    const key = issue.path.length > 0 ? issue.path.join(".") : "_root";
    if (!fieldErrors[key]) {
      fieldErrors[key] = [];
    }
    fieldErrors[key].push(issue.message);
  }
  return fieldErrors;
}

export function jsonNoStore<T>(data: T, status = 200): NextResponse<T> {
  return NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate",
      Pragma: "no-cache",
    },
  });
}

export function errorResponse(err: unknown, statusOverride?: number): NextResponse {
  if (err instanceof AppError) {
    return jsonNoStore(
      {
        error: {
          code: err.code,
          message: err.message,
          fieldErrors: err.fieldErrors ?? {},
        },
      },
      statusOverride ?? err.status
    );
  }

  if (err instanceof ZodError) {
    return jsonNoStore(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Validation failed",
          fieldErrors: zodToFieldErrors(err),
        },
      },
      statusOverride ?? 400
    );
  }

  const normalized = normalizeUnknownError(err);
  if (normalized) {
    return errorResponse(normalized, statusOverride);
  }

  const errorId = crypto.randomUUID();

  console.error(
    JSON.stringify({
      level: "error",
      event: "unhandled_api_error",
      errorId,
      message: err instanceof Error ? err.message : String(err),
      stack: err instanceof Error ? err.stack : undefined,
      timestamp: new Date().toISOString(),
    })
  );

  return jsonNoStore(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: `Something went wrong. Please try again. Reference: ${errorId}`,
        fieldErrors: {},
      },
    },
    statusOverride ?? 500
  );
}
