import { authenticateRequest } from "@/lib/auth";
import { ok, failFrom } from "@/lib/response";
import { QUESTIONS, CATEGORIES } from "@/lib/questionnaire/catalog";

export async function GET(request: Request, { params }: { params: { id: string } }) {
  try {
    const { userId, supabase } = await authenticateRequest(request);
    const project = await supabase.from("projects").select("user_id").eq("id", params.id).single();
    if (project.error || !project.data || project.data.user_id !== userId) throw new Error("forbidden");

    let session = (await supabase.from("questionnaire_sessions").select("*").eq("project_id", params.id).single()).data;
    if (!session) {
      session = (await supabase.from("questionnaire_sessions").insert({ project_id: params.id, user_id: userId }).select().single()).data;
    }

    const { data: answers } = await supabase.from("questionnaire_answers").select("question_id, value").eq("session_id", session.id);
    return ok({
      session: { id: session.id, status: session.status, visitedCategories: session.visited_categories },
      answers: answers ?? [],
      catalog: { categories: CATEGORIES, questions: QUESTIONS },
    });
  } catch (err) {
    return failFrom(err);
  }
}
