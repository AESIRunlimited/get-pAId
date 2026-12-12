import { z } from "zod";
import { authenticateRequest } from "@/lib/auth";
import { ok, failFrom } from "@/lib/response";
import { supabaseAdmin } from "@/lib/auth";

const createSchema = z.object({
  name: z.string().min(1).max(120),
  sourceType: z.enum(["github_repo", "snapshot"]),
  sourceRef: z.string().max(300).optional(),
});

export async function GET(request: Request) {
  try {
    const { userId, supabase } = await authenticateRequest(request);
    const { data, error } = await supabase.from("projects").select("*").order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return ok({ projects: data });
  } catch (err) {
    return failFrom(err);
  }
}

export async function POST(request: Request) {
  try {
    const { userId, supabase } = await authenticateRequest(request);
    const body = createSchema.parse(await request.json());
    const { data: project, error } = await supabase
      .from("projects")
      .insert({ user_id: userId, name: body.name, source_type: body.sourceType, source_ref: body.sourceRef ?? null })
      .select()
      .single();
    if (error) throw new Error(error.message);

    if (body.sourceType === "github_repo") {
      await supabaseAdmin().from("audit_logs").insert({ user_id: userId, action: "project.created", project_id: project.id, metadata: { source: body.sourceRef } });
    }
    return ok({ project });
  } catch (err) {
    return failFrom(err);
  }
}
