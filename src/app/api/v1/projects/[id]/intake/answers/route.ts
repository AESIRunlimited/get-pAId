import { z } from "zod";
import { authenticateRequest } from "@/lib/auth";
import { ok, failFrom } from "@/lib/response";
import { resolveIntake, estimateFees } from "@/lib/questionnaire/engine";

const putSchema = z.object({
  answers: z.array(
    z.object({
      questionId: z.string().min(1),
      value: z.union([z.string(), z.array(z.string()), z.number(), z.boolean()]),
    })
  ).max(64),
  currentCategory: z.string().optional(),
});

export async function PUT(request: Request, { params }: { params: { id: string } }) {
  try {
    const { userId, supabase } = await authenticateRequest(request);
    const project = await supabase.from("projects").select("user_id").eq("id", params.id).single();
    if (project.error || !project.data || project.data.user_id !== userId) throw new Error("forbidden");

    const body = putSchema.parse(await request.json());
    let session = (await supabase.from("questionnaire_sessions").select("id").eq("project_id", params.id).single()).data;
    if (!session) {
      session = (await supabase.from("questionnaire_sessions").insert({ project_id: params.id, user_id: userId }).select("id").single()).data;
    }
    if (!session) throw new Error("Failed to create intake session");

    if (body.answers.length > 0) {
      const { error } = await supabase.from("questionnaire_answers").upsert(
        body.answers.map((a) => ({
          session_id: session.id,
          project_id: params.id,
          user_id: userId,
          question_id: a.questionId,
          value: a.value,
        })),
        { onConflict: "session_id,question_id" }
      );
      if (error) throw new Error(error.message);
    }

    if (body.currentCategory) {
      const { data: existing } = await supabase.from("questionnaire_sessions").select("visited_categories").eq("id", session.id).single();
      const visited = new Set<string>([...(existing?.visited_categories ?? []), body.currentCategory]);
      await supabase.from("questionnaire_sessions").update({ current_category: body.currentCategory, visited_categories: [...visited] }).eq("id", session.id);
    }

    const { data: all } = await supabase.from("questionnaire_answers").select("question_id, value").eq("session_id", session.id);
    const answers = (all ?? []).map((a: { question_id: string; value: unknown }) => ({ questionId: a.question_id, value: a.value }) as never);

    const resolution = resolveIntake(answers);
    const fees = estimateFees(answers);
    return ok({ resolution, feeBreakdown: fees });
  } catch (err) {
    return failFrom(err);
  }
}
