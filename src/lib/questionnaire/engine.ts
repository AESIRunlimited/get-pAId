import {
  BOOLEAN_FEATURE_MAP,
  CONFLICT_RULES,
  DEPENDENCIES,
  FEATURE_LABELS,
  QUESTIONS,
  QUESTION_FEATURE_MAP,
} from "@/lib/questionnaire/catalog";
import type {
  AnswerEntry,
  AnswerValue,
  FeeBreakdown,
  FeeLineItem,
  ResolvedIntake,
} from "@/lib/types";

export function getQuestion(id: string) {
  return QUESTIONS.find((q) => q.id === id);
}

function answerIncludes(value: AnswerValue, needle: string): boolean {
  if (Array.isArray(value)) return value.includes(needle);
  if (typeof value === "string") return value === needle;
  return false;
}

function isVisible(questionId: string, answers: Map<string, AnswerValue>, seen = new Set<string>()): boolean {
  if (seen.has(questionId)) return true;
  seen.add(questionId);
  const question = getQuestion(questionId);
  if (!question?.showWhen) return true;
  const dep = answers.get(question.showWhen.questionId);
  if (dep === undefined) return false;
  if (question.showWhen.includes !== undefined) return answerIncludes(dep, question.showWhen.includes);
  if (question.showWhen.equals !== undefined) return dep === question.showWhen.equals;
  return true;
}

/** Features contributed by a single answer. */
export function featuresForAnswer(questionId: string, value: AnswerValue): string[] {
  const features = new Set<string>();
  const mapped = QUESTION_FEATURE_MAP[questionId];
  if (mapped) {
    const values = Array.isArray(value) ? value : [value];
    for (const v of values) {
      for (const f of mapped[String(v)] ?? []) features.add(f);
    }
  }
  const boolFeature = BOOLEAN_FEATURE_MAP[questionId];
  if (boolFeature && value === true) features.add(boolFeature);
  if (questionId === "primary_model" && typeof value === "string") {
    if (value !== "one_time") features.add("webhooks");
  }
  if (questionId === "checkout_style" && value === "hosted_checkout") features.add("webhooks");
  if (questionId === "webhook_platform") features.add("webhooks");
  return [...features];
}

export function featuresFromAnswers(answers: AnswerEntry[]): string[] {
  const set = new Set<string>();
  for (const a of answers) {
    for (const f of featuresForAnswer(a.questionId, a.value)) set.add(f);
  }
  return [...set];
}

/** Transitive dependency resolution: a dependency can itself add required features. */
const DEPENDENCY_PROVIDES: Record<string, string[]> = {
  subscriptions: ["subscriptions"],
  region_eu: [],
  multi_region: [],
};

export function resolveIntake(answers: AnswerEntry[]): ResolvedIntake {
  const map = new Map(answers.map((a) => [a.questionId, a.value]));
  const visibleQuestionIds = QUESTIONS.filter((q) => isVisible(q.id, map)).map((q) => q.id);

  const features = new Set(featuresFromAnswers(answers));

  const resolvedDependencies: ResolvedIntake["resolvedDependencies"] = [];
  for (const dep of DEPENDENCIES) {
    if (!map.has(dep.questionId)) continue;
    if (features.has(dep.requiresFeature)) {
      resolvedDependencies.push(dep);
      for (const provided of DEPENDENCY_PROVIDES[dep.requiresFeature] ?? []) features.add(provided);
    }
  }

  const conflicts: ResolvedIntake["conflicts"] = [];
  for (const rule of CONFLICT_RULES) {
    const value = map.get(rule.questionId);
    if (value === undefined) continue;
    const matches =
      rule.ifValue === "true"
        ? value === true
        : rule.ifValue === "false"
          ? value === false
          : answerIncludes(value, rule.ifValue);
    if (!matches) continue;

    if (rule.questionId === "average_order_value" && rule.againstFeature === "flat") {
      const aov = Number(value);
      const pricing = map.get("pricing_structure");
      if (!(Number.isFinite(aov) && aov > 0 && aov < 15 && pricing === "flat")) continue;
    }
    if (rule.againstFeature === "region_eu") {
      const regions = map.get(rule.againstQuestionId);
      const hasEu = Array.isArray(regions) && (regions.includes("eu") || regions.includes("global"));
      if (hasEu) continue;
    }
    if (rule.type === "conflict" && rule.againstQuestionId === "primary_model") {
      const model = map.get("primary_model");
      if (model !== "one_time") continue;
    }
    conflicts.push({ type: rule.type, questionId: rule.questionId, message: rule.message });
  }

  let estimatedMinutes = 0;
  for (const q of QUESTIONS) {
    if (!visibleQuestionIds.includes(q.id)) continue;
    const value = map.get(q.id);
    if (q.estimatedMinutes) estimatedMinutes += q.estimatedMinutes;
    if (q.options && value !== undefined) {
      const values = Array.isArray(value) ? value : [value];
      for (const v of values) {
        const option = q.options.find((o) => o.value === String(v));
        if (option?.estimatedMinutes) estimatedMinutes += option.estimatedMinutes;
      }
    }
  }

  return { visibleQuestionIds, features: [...features], resolvedDependencies, conflicts, estimatedMinutes };
}

export function featureLabel(key: string): string {
  return FEATURE_LABELS[key] ?? key;
}

// ---------------------------------------------------------------------------
// Itemized US Stripe fee estimation (deterministic, no LLM)
// ---------------------------------------------------------------------------
interface MethodRate {
  label: string;
  ratePct: number;
  fixedCents: number;
  cap?: number;
}

const METHOD_RATES: Record<string, MethodRate> = {
  card: { label: "Cards (Visa/MC/Discover)", ratePct: 2.9, fixedCents: 30 },
  amex: { label: "American Express", ratePct: 3.5, fixedCents: 30 },
  ach: { label: "ACH Direct Debit", ratePct: 0.8, fixedCents: 0, cap: 500 },
  sepa: { label: "SEPA Direct Debit", ratePct: 0.8, fixedCents: 0 },
  crypto: { label: "Crypto settlement", ratePct: 1.0, fixedCents: 0 },
};

export function estimateFees(answers: AnswerEntry[]): FeeBreakdown {
  const map = new Map(answers.map((a) => [a.questionId, a.value]));
  const monthlyVolume = Math.max(0, Math.floor(Number(map.get("monthly_volume") ?? 0)) || 0);
  const aov = Math.max(0, Number(map.get("average_order_value") ?? 0)) || 0;
  const currency = String(map.get("currency") ?? "usd").toUpperCase();

  const methods: { key: keyof typeof METHOD_RATES; share: number }[] = [];
  const cardNetworks = map.get("card_networks");
  methods.push({
    key: Array.isArray(cardNetworks) && cardNetworks.includes("amex") ? "amex" : "card",
    share: 0.85,
  });
  if (map.get("ach_debit") === true) methods.push({ key: "ach", share: 0.1 });
  if (map.get("sepa_debit") === true) methods.push({ key: "sepa", share: 0.04 });
  if (map.get("crypto") === true) methods.push({ key: "crypto", share: 0.01 });

  const shareTotal = methods.reduce((s, m) => s + m.share, 0) || 1;

  let crossBorder = map.get("cross_border") === true;
  const regions = map.get("customer_regions");
  if (Array.isArray(regions) && regions.length > 1) crossBorder = true;

  const lines: FeeLineItem[] = [];
  for (const m of methods) {
    const rate = METHOD_RATES[m.key];
    const volume = Math.round((monthlyVolume * m.share) / shareTotal);
    let effectiveRatePct = rate.ratePct + (crossBorder ? 1.5 : 0);
    let fee = (volume * (aov * (effectiveRatePct / 100) * 100 + rate.fixedCents)) / 100;
    if (rate.cap !== undefined && aov > 0) {
      const capFee = (volume * Math.min(aov * (effectiveRatePct / 100) * 100, rate.cap)) / 100;
      if (capFee < fee) {
        fee = capFee;
        effectiveRatePct = Number(((fee / Math.max(volume * aov, 1)) * 100).toFixed(3));
      }
    }
    lines.push({
      method: rate.label,
      monthlyVolume: volume,
      averageTransactionValue: aov,
      effectiveRatePct: Number(effectiveRatePct.toFixed(3)),
      fixedFeeCents: rate.fixedCents,
      monthlyFee: Number(fee.toFixed(2)),
    });
  }

  const total = lines.reduce((s, l) => s + l.monthlyFee, 0);
  const gross = monthlyVolume * aov;
  const flatFeeImpact =
    aov > 0 && aov < 15
      ? `At $${aov.toFixed(2)} AOV the fixed $0.30 card fee alone is ${((0.3 / aov) * 100).toFixed(1)}% of each transaction — consider minimum charges or bundling.`
      : null;

  return {
    currency,
    monthlyVolume,
    averageTransactionValue: aov,
    monthlyGrossVolume: Number(gross.toFixed(2)),
    lines,
    totalMonthlyFees: Number(total.toFixed(2)),
    flatFeeImpactWarning: flatFeeImpact,
  };
}
