import { ApiError, type ErrorDetail } from "./errors.ts";

/**
 * Input validation at the edge.
 *
 * Rules worth copying:
 * - Validate *unknown* input; never trust the caller's types.
 * - Collect every problem and report them together, so a form can
 *   highlight all bad fields in one round trip.
 * - Reject unknown fields instead of silently ignoring them — a typo'd
 *   field name (`emial`) should fail loudly, not drop data.
 * - Return a clean, typed value; the rest of the app never re-checks.
 */

export interface LeadInput {
  name: string;
  email: string;
  company?: string;
  message: string;
  budgetUsd?: number;
}

const ALLOWED_FIELDS = new Set(["name", "email", "company", "message", "budgetUsd"]);

// Deliberately simple: presence of "@" and a dot in the domain.
// Real deliverability checks belong to a verification service, not a regex.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function readString(
  input: Record<string, unknown>,
  field: string,
  opts: { required: boolean; min: number; max: number },
  details: ErrorDetail[],
): string | undefined {
  const value = input[field];
  if (value === undefined || value === null || value === "") {
    if (opts.required) details.push({ field, issue: "is required" });
    return undefined;
  }
  if (typeof value !== "string") {
    details.push({ field, issue: "must be a string" });
    return undefined;
  }
  const trimmed = value.trim();
  if (trimmed.length < opts.min) {
    details.push({ field, issue: `must be at least ${opts.min} characters` });
    return undefined;
  }
  if (trimmed.length > opts.max) {
    details.push({ field, issue: `must be at most ${opts.max} characters` });
    return undefined;
  }
  return trimmed;
}

export function validateLeadInput(raw: unknown): LeadInput {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw ApiError.validation([{ field: "body", issue: "must be a JSON object" }]);
  }
  const input = raw as Record<string, unknown>;
  const details: ErrorDetail[] = [];

  for (const key of Object.keys(input)) {
    if (!ALLOWED_FIELDS.has(key)) {
      details.push({ field: key, issue: "is not a recognised field" });
    }
  }

  const name = readString(input, "name", { required: true, min: 2, max: 80 }, details);
  const email = readString(input, "email", { required: true, min: 3, max: 254 }, details);
  if (email !== undefined && !EMAIL_RE.test(email)) {
    details.push({ field: "email", issue: "must be a valid email address" });
  }
  const company = readString(input, "company", { required: false, min: 2, max: 120 }, details);
  const message = readString(input, "message", { required: true, min: 10, max: 2000 }, details);

  let budgetUsd: number | undefined;
  const rawBudget = input["budgetUsd"];
  if (rawBudget !== undefined && rawBudget !== null) {
    if (typeof rawBudget !== "number" || !Number.isFinite(rawBudget)) {
      details.push({ field: "budgetUsd", issue: "must be a number" });
    } else if (rawBudget < 0 || rawBudget > 1_000_000) {
      details.push({ field: "budgetUsd", issue: "must be between 0 and 1000000" });
    } else {
      budgetUsd = Math.round(rawBudget * 100) / 100;
    }
  }

  if (details.length > 0 || name === undefined || email === undefined || message === undefined) {
    throw ApiError.validation(details);
  }

  const lead: LeadInput = { name, email: email.toLowerCase(), message };
  if (company !== undefined) lead.company = company;
  if (budgetUsd !== undefined) lead.budgetUsd = budgetUsd;
  return lead;
}

/** Parse `?limit=&offset=` with hard caps — unbounded lists are a DoS gift. */
export function parsePagination(params: URLSearchParams): { limit: number; offset: number } {
  const details: ErrorDetail[] = [];
  const read = (field: string, fallback: number, max: number): number => {
    const raw = params.get(field);
    if (raw === null) return fallback;
    const value = Number(raw);
    if (!Number.isInteger(value) || value < 0 || value > max) {
      details.push({ field, issue: `must be an integer between 0 and ${max}` });
      return fallback;
    }
    return value;
  };
  const limit = read("limit", 20, 100);
  const offset = read("offset", 0, 100_000);
  if (limit === 0) details.push({ field: "limit", issue: "must be at least 1" });
  if (details.length > 0) throw ApiError.validation(details);
  return { limit, offset };
}
