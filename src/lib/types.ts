import { z } from "zod";

// ---------------------------------------------------------------------------
// API envelope — identical shape for web + future Kotlin client
// ---------------------------------------------------------------------------
export interface ApiEnvelope<T> {
  ok: boolean;
  data?: T;
  error?: { code: string; message: string; details?: unknown };
}

export const MODES = ["test", "live"] as const;
export type StripeMode = (typeof MODES)[number];

// ---------------------------------------------------------------------------
// Scanner
// ---------------------------------------------------------------------------
export interface CodeScanSignals {
  hasStripeSdk: boolean;
  hasWebhookSignatureCheck: boolean;
  hasWebhookDeduplication: boolean;
  hasIdempotencyKeys: boolean;
  hasCustomerPortalRoute: boolean;
  hasEntitlementsCheck: boolean;
  hasCheckoutSession: boolean;
  hasPaymentElement: boolean;
  hasSubscriptions: boolean;
}

export interface CapabilityGap {
  id: string;
  capability: string;
  priority: "critical" | "high" | "medium" | "low";
  title: string;
  description: string;
  suggestedFix: string;
  evidencePaths: string[];
}

export interface ScanFinding {
  path: string;
  line: number | null;
  rule: string;
  severity: "info" | "warning" | "critical";
  message: string;
}

export interface ScanResult {
  fileCount: number;
  scannedPaths: string[];
  stripeSdkVersion: string | null;
  stripeApiVersion: string | null;
  signals: CodeScanSignals;
  gaps: CapabilityGap[];
  findings: ScanFinding[];
  detectedFrameworks: string[];
}

export const scanFileSchema = z.object({
  path: z.string().min(1).max(512),
  content: z.string().max(512_000),
});
export type ScanFile = z.infer<typeof scanFileSchema>;

export const startScanSchema = z.object({
  githubRepo: z.string().regex(/^[\w.-]+\/[\w.-]+$/).optional(),
  branch: z.string().optional(),
  files: z.array(scanFileSchema).max(2000).optional(),
});
export type StartScanInput = z.infer<typeof startScanSchema>;

// ---------------------------------------------------------------------------
// Questionnaire
// ---------------------------------------------------------------------------
export type QuestionType = "single" | "multi" | "text" | "number" | "boolean";

export interface QuestionOption {
  value: string;
  label: string;
  feature?: string;
  estimatedMinutes?: number;
}

export interface QuestionDependency {
  questionId: string;
  requiresFeature: string;
}

export interface QuestionConflictRule {
  type: "conflict" | "warning";
  questionId: string;
  ifValue: string;
  againstQuestionId: string;
  againstFeature: string;
  message: string;
}

export interface Question {
  id: string;
  category: string;
  order: number;
  prompt: string;
  help?: string;
  type: QuestionType;
  options?: QuestionOption[];
  placeholder?: string;
  showWhen?: { questionId: string; includes?: string; equals?: string | boolean };
  addsFeature?: string[];
  estimatedMinutes?: number;
}

export interface QuestionCategory {
  id: string;
  label: string;
  description: string;
}

export type AnswerValue = string | string[] | number | boolean;

export interface AnswerEntry {
  questionId: string;
  value: AnswerValue;
}

export interface ResolvedIntake {
  visibleQuestionIds: string[];
  features: string[];
  resolvedDependencies: QuestionDependency[];
  conflicts: { type: "conflict" | "warning"; questionId: string; message: string }[];
  estimatedMinutes: number;
}

export interface FeeLineItem {
  method: string;
  monthlyVolume: number;
  averageTransactionValue: number;
  effectiveRatePct: number;
  fixedFeeCents: number;
  monthlyFee: number;
}

export interface FeeBreakdown {
  currency: string;
  monthlyVolume: number;
  averageTransactionValue: number;
  monthlyGrossVolume: number;
  lines: FeeLineItem[];
  totalMonthlyFees: number;
  flatFeeImpactWarning: string | null;
}

// ---------------------------------------------------------------------------
// Unified plan
// ---------------------------------------------------------------------------
export interface PlanFeature {
  key: string;
  title: string;
  source: "intake" | "code_gap";
  description: string;
  dependsOn: string[];
  estimatedMinutes: number;
}

export interface PlanActionItemDTO {
  id: string;
  seq: number;
  kind: "stripe_resource" | "code_change" | "config";
  title: string;
  detail: Record<string, unknown>;
  dependsOn: string[];
  estimatedMinutes: number;
  approvalState: "pending" | "approved" | "rejected";
  approvedPlatform: "web" | "android" | null;
}

// ---------------------------------------------------------------------------
// Execution
// ---------------------------------------------------------------------------
export interface ExecutionStepLogDTO {
  id: string;
  seq: number;
  stepKind: string;
  title: string;
  status: "pending" | "running" | "succeeded" | "failed" | "skipped" | "retrying";
  attempt: number;
  idempotencyKey: string | null;
  provisionedResourceIds: string[];
  hasRevealableSecret: boolean;
  error: string | null;
  detail: Record<string, unknown>;
  createdAt: string;
  finishedAt: string | null;
}

export interface ExecutionBatchDTO {
  id: string;
  projectId: string;
  planId: string;
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  livemode: boolean;
  totalSteps: number;
  completedSteps: number;
  failedSteps: number;
  githubPrUrl: string | null;
  hasPatchBundle: boolean;
  createdAt: string;
  finishedAt: string | null;
}

// ---------------------------------------------------------------------------
// Billing
// ---------------------------------------------------------------------------
export type PlanTier = "free" | "pro" | "studio";

export interface EntitlementDTO {
  entitlementKey: string;
  active: boolean;
  updatedAt: string;
}

export interface BillingStateDTO {
  plan: PlanTier;
  billingInterval: "monthly" | "annual";
  stripeCustomerId: string | null;
  entitlements: EntitlementDTO[];
}

export const PLAN_QUOTAS: Record<PlanTier, { scansPerMonth: number; projects: number; executionsPerMonth: number }> = {
  free: { scansPerMonth: 3, projects: 1, executionsPerMonth: 1 },
  pro: { scansPerMonth: 50, projects: 10, executionsPerMonth: 25 },
  studio: { scansPerMonth: 500, projects: 100, executionsPerMonth: 250 },
};
