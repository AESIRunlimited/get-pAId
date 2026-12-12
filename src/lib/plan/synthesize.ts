import { featureLabel } from "@/lib/questionnaire/engine";
import type {
  AnswerEntry,
  CapabilityGap,
  FeeBreakdown,
  PlanActionItemDTO,
  PlanFeature,
  ResolvedIntake,
} from "@/lib/types";

// Feature -> Stripe resource provisioning steps
const FEATURE_STEPS: Record<string, { kind: PlanActionItemDTO["kind"]; title: string; detail: Record<string, unknown>; minutes: number }[]> = {
  one_time: [
    { kind: "stripe_resource", title: "Create Product & one-time Price", detail: { resource: "product+price", mode: "per_product" }, minutes: 10 },
  ],
  subscriptions: [
    { kind: "stripe_resource", title: "Create Product & recurring Prices", detail: { resource: "product+price", recurring: true }, minutes: 15 },
    { kind: "code_change", title: "Implement subscription lifecycle webhooks", detail: { events: ["customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted", "invoice.paid", "invoice.payment_failed"] }, minutes: 25 },
  ],
  usage_based: [
    { kind: "stripe_resource", title: "Create metered Price", detail: { resource: "price", recurring: { usage_type: "metered" } }, minutes: 20 },
  ],
  checkout: [{ kind: "code_change", title: "Wire Checkout Session route", detail: { file: "api/checkout" }, minutes: 15 }],
  payment_element: [{ kind: "code_change", title: "Embed Payment Element", detail: { surface: "client" }, minutes: 30 }],
  customer_portal: [
    { kind: "stripe_resource", title: "Configure Billing Portal", detail: { resource: "billing_portal.configuration" }, minutes: 15 },
    { kind: "code_change", title: "Add portal session route", detail: { api: "billingPortal.sessions.create" }, minutes: 10 },
  ],
  entitlements: [
    { kind: "stripe_resource", title: "Create Entitlements Features", detail: { resource: "entitlements.feature" }, minutes: 15 },
    { kind: "code_change", title: "Add entitlements gating checks", detail: { api: "entitlements.activeEntitlements.list" }, minutes: 20 },
  ],
  webhooks: [
    { kind: "stripe_resource", title: "Create Webhook Endpoint", detail: { resource: "webhookendpoint", oneTimeSecret: true }, minutes: 10 },
    { kind: "code_change", title: "Verify signatures + deduplicate events", detail: { api: "constructEvent", dedup: true }, minutes: 20 },
  ],
  ach: [{ kind: "config", title: "Enable ACH Direct Debit", detail: { dashboard: true }, minutes: 5 }],
  sepa: [{ kind: "config", title: "Enable SEPA Direct Debit", detail: { dashboard: true }, minutes: 5 }],
  tax: [{ kind: "config", title: "Enable Stripe Tax", detail: { dashboard: true }, minutes: 15 }],
  invoicing: [{ kind: "config", title: "Enable invoice PDFs", detail: { setting: "invoice_pdf" }, minutes: 5 }],
};

const CODE_GAP_STEPS: Record<string, { kind: PlanActionItemDTO["kind"]; title: string; detail: Record<string, unknown>; minutes: number }> = {
  gap_stripe_sdk: { kind: "code_change", title: "Install & initialize Stripe SDK", detail: { package: "stripe" }, minutes: 20 },
  gap_webhook_signature: { kind: "code_change", title: "Add constructEvent signature verification", detail: { api: "webhooks.constructEvent" }, minutes: 20 },
  gap_webhook_dedup: { kind: "code_change", title: "Persist + check event IDs for dedup", detail: { table: "stripe_webhook_events" }, minutes: 25 },
  gap_idempotency: { kind: "code_change", title: "Add deterministic idempotency keys", detail: { option: "idempotencyKey" }, minutes: 20 },
  gap_customer_portal: { kind: "code_change", title: "Add Billing Portal session route", detail: { api: "billingPortal.sessions.create" }, minutes: 15 },
  gap_entitlements: { kind: "code_change", title: "Add entitlements entitlement checks", detail: { api: "activeEntitlements.list" }, minutes: 20 },
};

const DEFAULT_FEATURE_MINUTES = 15;

export interface SynthesizedPlan {
  summary: string;
  features: PlanFeature[];
  items: Omit<PlanActionItemDTO, "id">[];
  feeBreakdown: FeeBreakdown;
  estimatedMinutes: number;
}

export function synthesizePlan(input: {
  intake: ResolvedIntake;
  answers: AnswerEntry[];
  gaps: CapabilityGap[];
  feeBreakdown: FeeBreakdown;
}): SynthesizedPlan {
  const { intake, answers, gaps, feeBreakdown } = input;
  const featureSet = new Set(intake.features);

  const features: PlanFeature[] = [];
  for (const key of featureSet) {
    features.push({
      key,
      title: featureLabel(key),
      source: "intake",
      description: `Required by intake answers (business model: ${featureLabel(key)}).`,
      dependsOn: key === "webhooks" ? [] : [],
      estimatedMinutes: 0,
    });
  }
  for (const gap of gaps) {
    features.push({
      key: gap.id,
      title: gap.title,
      source: "code_gap",
      description: gap.description,
      dependsOn: gap.capability === "hasStripeSdk" ? [] : gap.capability === "hasWebhookSignatureCheck" ? ["gap_stripe_sdk"] : [],
      estimatedMinutes: 0,
    });
  }

  const rawItems: Omit<PlanActionItemDTO, "id">[] = [];
  let seq = 1;

  for (const [feature, steps] of Object.entries(FEATURE_STEPS)) {
    if (!featureSet.has(feature)) continue;
    for (const step of steps) {
      rawItems.push({
        seq: seq++,
        kind: step.kind,
        title: step.title,
        detail: { ...step.detail, feature },
        dependsOn: [],
        estimatedMinutes: step.minutes,
        approvalState: "pending",
        approvedPlatform: null,
      });
    }
  }

  for (const gap of gaps) {
    const step = CODE_GAP_STEPS[gap.id];
    if (!step) continue;
    rawItems.push({
      seq: seq++,
      kind: step.kind,
      title: step.title,
      detail: { ...step.detail, gapId: gap.id, priority: gap.priority },
      dependsOn: gap.capability === "hasStripeSdk" ? [] : ["Install & initialize Stripe SDK"],
      estimatedMinutes: step.minutes,
      approvalState: "pending",
      approvedPlatform: null,
    });
  }

  // Topological ordering by dependsOn (title-level references)
  const ordered = topoSort(rawItems).map((item, i) => ({ ...item, seq: i + 1 }));
  const estimatedMinutes =
    intake.estimatedMinutes + ordered.reduce((s, i) => s + i.estimatedMinutes, 0);

  const summary = buildSummary(featureSet, gaps, feeBreakdown, ordered.length, answers);

  return { summary, features, items: ordered, feeBreakdown, estimatedMinutes };
}

function topoSort(items: Omit<PlanActionItemDTO, "id">[]): Omit<PlanActionItemDTO, "id">[] {
  const byTitle = new Map(items.map((i) => [i.title, i]));
  const ordered: Omit<PlanActionItemDTO, "id">[] = [];
  const visiting = new Set<string>();
  const visited = new Set<string>();

  const visit = (item: Omit<PlanActionItemDTO, "id">) => {
    if (visited.has(item.title)) return;
    if (visiting.has(item.title)) return;
    visiting.add(item.title);
    for (const dep of item.dependsOn) {
      const depItem = byTitle.get(dep);
      if (depItem) visit(depItem);
    }
    visiting.delete(item.title);
    visited.add(item.title);
    ordered.push(item);
  };
  for (const item of items) visit(item);
  return ordered;
}

function buildSummary(
  featureSet: Set<string>,
  gaps: CapabilityGap[],
  fees: FeeBreakdown,
  itemCount: number,
  _answers: AnswerEntry[]
): string {
  const featureList = [...featureSet].slice(0, 6).map(featureLabel).join(", ");
  const criticalGaps = gaps.filter((g) => g.priority === "critical").length;
  return [
    `${itemCount} action items across ${featureSet.size} capabilities (${featureList}).`,
    criticalGaps > 0 ? `${criticalGaps} critical code gap(s) must be fixed before going live.` : "No critical code gaps detected.",
    `Projected Stripe fees: $${fees.totalMonthlyFees.toFixed(2)}/mo on $${fees.monthlyGrossVolume.toFixed(2)} gross volume.`,
  ].join(" ");
}
