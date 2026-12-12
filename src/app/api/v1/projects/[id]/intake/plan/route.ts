import { authenticateRequest, supabaseAdmin } from "@/lib/auth";
import { ok, failFrom } from "@/lib/response";
import { resolveIntake, estimateFees } from "@/lib/questionnaire/engine";
import { synthesizePlan } from "@/lib/plan/synthesize";
import type { AnswerEntry } from "@/lib/types";

export async function POST(request: Request, { params }: { params: { id: string } }) {
  try {
    const { userId, supabase } = await authenticateRequest(request);
    const project = await supabase.from("projects").select("user_id").eq("id", params.id).single();
    if (project.error || !project.data || project.data.user_id !== userId) throw new Error("forbidden");

    const session = (await supabase.from("questionnaire_sessions").select("id").eq("project_id", params.id).single()).data;
    if (!session) throw new Error("No intake session; answer questions first");
    const { data: answerRows } = await supabase.from("questionnaire_answers").select("question_id, value").eq("session_id", session.id);
    const answers = (answerRows ?? []).map((a: { question_id: string; value: unknown }) => ({ questionId: a.question_id, value: a.value }) as AnswerEntry);

    const latestScan = (await supabase.from("scan_runs").select("gaps").eq("project_id", params.id).eq("status", "completed").order("created_at", { ascending: false }).limit(1)).data?.[0];
    const gaps = latestScan?.gaps ?? [];

    const intake = resolveIntake(answers);
    const feeBreakdown = estimateFees(answers);
    const plan = synthesizePlan({ intake, answers, gaps, feeBreakdown });

    const { data: existingPlans } = await supabase.from("unified_plans").select("id, version").eq("project_id", params.id).order("created_at", { ascending: false }).limit(1);
    const version = (existingPlans?.[0]?.version ?? 0) + 1;

    const { data: created } = await supabaseAdmin()
      .from("unified_plans")
      .insert({
        project_id: params.id,
        user_id: userId,
        version,
        summary: plan.summary,
        features: plan.features,
        dependencies: intake.resolvedDependencies,
        conflicts: intake.conflicts,
        warnings: intake.conflicts.filter((c) => c.type === "warning"),
        fee_breakdown: feeBreakdown,
        estimated_minutes: plan.estimatedMinutes,
      })
      .select()
      .single();

    const items = plan.items.map((item, i) => ({
      plan_id: created.id,
      project_id: params.id,
      user_id: userId,
      seq: i + 1,
      kind: item.kind,
      title: item.title,
      detail: item.detail,
      depends_on: item.dependsOn,
      estimated_minutes: item.estimatedMinutes,
    }));
    if (items.length > 0) {
      const { error: itemError } = await supabaseAdmin().from("plan_action_items").insert(items);
      if (itemError) throw new Error(itemError.message);
    }

    await supabase.from("questionnaire_sessions").update({ status: "completed" }).eq("id", session.id);

    const { data: itemRows } = await supabase.from("plan_action_items").select("*").eq("plan_id", created.id).order("seq");
    return ok({ plan: created, items: itemRows });
  } catch (err) {
    return failFrom(err);
  }
}

export async function GET(request: Request, { params }: { params: { id: string } }) {
  try {
    const { userId, supabase } = await authenticateRequest(request);
    const project = await supabase.from("projects").select("user_id").eq("id", params.id).single();
    if (project.error || !project.data || project.data.user_id !== userId) throw new Error("forbidden");
    const plan = (await supabase.from("unified_plans").select("*").eq("project_id", params.id).order("created_at", { ascending: false }).limit(1)).data?.[0] ?? null;
    const items = plan ? (await supabase.from("plan_action_items").select("*").eq("plan_id", plan.id).order("seq")).data ?? [] : [];
    return ok({ plan, items });
  } catch (err) {
    return failFrom(err);
  }
}
