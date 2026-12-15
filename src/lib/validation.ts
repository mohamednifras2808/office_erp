import { z } from "zod";

export const periodMonthSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Period month must be in YYYY-MM format");

export const moneyStringSchema = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => /^-?\d+(\.\d{1,2})?$/.test(v), "Must be a valid decimal amount with up to 2 decimal places");

export const nonNegativeMoneySchema = moneyStringSchema.refine(
  (v) => Number(v) >= 0,
  "Amount must be zero or positive"
);

export const positiveMoneySchema = moneyStringSchema.refine(
  (v) => Number(v) > 0,
  "Amount must be greater than zero"
);

export const employeeClassificationSchema = z.enum(["GUARD", "SUPERVISOR"]);
export const employeeStatusSchema = z.enum(["ACTIVE", "INACTIVE", "TERMINATED"]);
export const salaryModeSchema = z.enum(["MONTHLY", "DAILY"]);
export const entityStatusSchema = z.enum(["ACTIVE", "INACTIVE"]);
export const paymentMethodSchema = z.enum(["CASH", "BANK_TRANSFER", "UPI", "CHEQUE"]);
export const advanceTypeSchema = z.enum(["ADVANCE", "LOAN", "UNIFORM_RECOVERY", "DEDUCTION"]);
export const advanceStatusSchema = z.enum(["ACTIVE", "SETTLED", "CANCELLED"]);

export const aadhaarSchema = z
  .string()
  .transform((v) => v.replace(/\s+/g, ""))
  .refine((v) => /^\d{12}$/.test(v), "Aadhaar must be a 12-digit number");

export const phoneSchema = z
  .string()
  .transform((v) => v.replace(/[\s-]/g, ""))
  .refine((v) => /^(\+91)?[6-9]\d{9}$/.test(v), "Enter a valid 10-digit Indian mobile number");

export const optionalPanSchema = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((v) => (v && v.length > 0 ? v.toUpperCase() : null))
  .refine((v) => v === null || /^[A-Z]{5}\d{4}[A-Z]$/.test(v), "PAN must match format ABCDE1234F");

export const createEmployeeSchema = z.object({
  name: z.string().trim().min(2, "Employee name is required").max(120),
  phone: phoneSchema,
  aadhaar: aadhaarSchema,
  pan: optionalPanSchema,
  classification: employeeClassificationSchema.optional().default("GUARD"),
  status: employeeStatusSchema.optional().default("ACTIVE"),
  siteId: z.string().trim().optional().nullable().transform((v) => (v ? v : null)),
  salaryMode: salaryModeSchema.optional().default("MONTHLY"),
  baseSalary: nonNegativeMoneySchema.optional().default("0.00"),
  dailyRate: nonNegativeMoneySchema.optional().default("0.00"),
  bankAccount: z.string().trim().max(34).optional().nullable().transform((v) => (v ? v : null)),
  ifsc: z.string().trim().max(11).optional().nullable().transform((v) => (v ? v.toUpperCase() : null)),
  joiningDate: z.string().trim().optional().nullable().transform((v) => (v ? v : null)),
  notes: z.string().trim().max(500).optional().nullable().transform((v) => (v ? v : null)),
});

export const updateEmployeeSchema = createEmployeeSchema.partial().extend({
  terminationDate: z.string().trim().optional().nullable().transform((v) => (v ? v : null)),
  terminationNote: z.string().trim().max(500).optional().nullable().transform((v) => (v ? v : null)),
  reason: z.string().trim().max(300).optional(),
});

export const reasonRequiredSchema = z.object({
  reason: z.string().trim().min(3, "A reason of at least 3 characters is required").max(500),
});

export const createClientSchema = z.object({
  name: z.string().trim().min(2, "Client name is required").max(150),
  contactName: z.string().trim().max(120).optional().nullable().transform((v) => (v ? v : null)),
  contactPhone: z.string().trim().max(20).optional().nullable().transform((v) => (v ? v : null)),
  contactEmail: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null))
    .refine((v) => v === null || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Invalid email address"),
  address: z.string().trim().max(300).optional().nullable().transform((v) => (v ? v : null)),
  pan: optionalPanSchema,
  gstin: z.string().trim().max(15).optional().nullable().transform((v) => (v ? v.toUpperCase() : null)),
  status: entityStatusSchema.optional().default("ACTIVE"),
});

export const updateClientSchema = createClientSchema.partial();

export const createSiteSchema = z.object({
  clientId: z.string().trim().min(1, "Client is required"),
  name: z.string().trim().min(2, "Site name is required").max(150),
  address: z.string().trim().max(300).optional().nullable().transform((v) => (v ? v : null)),
  guardRate: nonNegativeMoneySchema.optional().default("0.00"),
  supervisorRate: nonNegativeMoneySchema.optional().default("0.00"),
  requiredGuards: z.coerce.number().int().min(0).max(500).optional().default(1),
  status: entityStatusSchema.optional().default("ACTIVE"),
});

export const updateSiteSchema = createSiteSchema.partial();

export const attendanceRowSchema = z.object({
  employeeId: z.string().trim().min(1),
  siteId: z.string().trim().min(1),
  presentDays: z.coerce.number().min(0).max(31),
  weeklyOffs: z.coerce.number().min(0).max(10).default(0),
  extraDuties: z.coerce.number().min(0).max(31).default(0),
  overtimeHours: z.coerce.number().min(0).max(300).default(0),
  notes: z.string().trim().max(300).optional().nullable(),
});

export const saveAttendanceSchema = z.object({
  periodMonth: periodMonthSchema,
  siteId: z.string().trim().min(1),
  rows: z.array(attendanceRowSchema).min(1, "At least one attendance row is required"),
});

export const createAdvanceSchema = z.object({
  employeeId: z.string().trim().min(1, "Employee is required"),
  type: advanceTypeSchema.default("ADVANCE"),
  amount: positiveMoneySchema,
  monthlyEmi: nonNegativeMoneySchema.optional().default("0.00"),
  effectiveDate: z.string().trim().min(1, "Effective date is required"),
  reason: z.string().trim().min(3, "Reason is required").max(500),
  notes: z.string().trim().max(500).optional().nullable().transform((v) => (v ? v : null)),
});

export const updateAdvanceSchema = z.object({
  type: advanceTypeSchema.optional(),
  amount: positiveMoneySchema.optional(),
  remaining: nonNegativeMoneySchema.optional(),
  monthlyEmi: nonNegativeMoneySchema.optional(),
  effectiveDate: z.string().trim().optional(),
  status: advanceStatusSchema.optional(),
  notes: z.string().trim().max(500).optional().nullable(),
  reason: z.string().trim().min(3, "Reason for updating advance is required").max(500),
});

export const createPaymentSchema = z
  .object({
    amount: moneyStringSchema,
    paymentDate: z.string().trim().min(1, "Payment date is required"),
    method: paymentMethodSchema.default("BANK_TRANSFER"),
    reference: z.string().trim().max(100).optional().nullable().transform((v) => (v ? v : null)),
    note: z.string().trim().max(500).optional().nullable().transform((v) => (v ? v : null)),
    isCorrection: z.boolean().optional().default(false),
    parentPaymentId: z.string().trim().optional().nullable().transform((v) => (v ? v : null)),
    correctionReason: z.string().trim().max(500).optional().nullable().transform((v) => (v ? v : null)),
    idempotencyKey: z.string().trim().max(120).optional().nullable().transform((v) => (v ? v : null)),
  })
  .superRefine((val, ctx) => {
    const num = Number(val.amount);
    if (!val.isCorrection && num <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["amount"],
        message: "Payment amount must be positive unless recording an explicit correction/reversal",
      });
    }
    if (val.isCorrection && (!val.correctionReason || val.correctionReason.trim().length < 3)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["correctionReason"],
        message: "A reason is required for corrections or reversals",
      });
    }
  });

export const updatePaymentSchema = z.object({
  amount: positiveMoneySchema.optional(),
  paymentDate: z.string().trim().optional(),
  method: paymentMethodSchema.optional(),
  reference: z.string().trim().max(100).optional().nullable(),
  note: z.string().trim().max(500).optional().nullable(),
  reason: z.string().trim().min(3, "Reason is required to edit a recorded payment").max(500),
});

export const createClientInvoiceSchema = z.object({
  clientId: z.string().trim().min(1, "Client is required"),
  siteId: z.string().trim().optional().nullable().transform((v) => (v ? v : null)),
  periodMonth: periodMonthSchema,
  invoiceNumber: z.string().trim().min(2).max(60).optional(),
  totalAmount: positiveMoneySchema,
  dueDate: z.string().trim().optional().nullable().transform((v) => (v ? v : null)),
  notes: z.string().trim().max(500).optional().nullable().transform((v) => (v ? v : null)),
});

export const updateClientInvoiceSchema = createClientInvoiceSchema.partial().extend({
  reason: z.string().trim().min(3, "Reason for updating invoice is required").max(500),
});

export const workspaceSettingsSchema = z.object({
  workspaceName: z.string().trim().min(2, "Workspace name is required").max(100),
  workspaceIcon: z.enum(["shield", "building", "lock", "briefcase", "badge"]),
  operatorName: z.string().trim().min(2, "Operator name is required").max(80),
});

export const loginSchema = z.object({
  username: z.string().trim().min(2, "Username is required").max(80),
  password: z.string().min(6, "Password must be at least 6 characters").max(128),
});

export function maskAadhaar(aadhaar: string, unmasked = false): string {
  const clean = aadhaar.replace(/\s+/g, "");
  if (unmasked) {
    return clean.replace(/(\d{4})(\d{4})(\d{4})/, "$1 $2 $3");
  }
  if (clean.length < 4) return "XXXX";
  return `XXXX XXXX ${clean.slice(-4)}`;
}

export function maskBankAccount(account: string | null | undefined, unmasked = false): string | null {
  if (!account) return null;
  if (unmasked) return account;
  if (account.length <= 4) return "XXXX";
  return `${"X".repeat(Math.max(4, account.length - 4))}${account.slice(-4)}`;
}
