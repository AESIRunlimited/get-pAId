import { z } from "zod";
import { authenticateRequest } from "@/lib/auth";
import { ok, failFrom } from "@/lib/response";

const patchSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  inferredBusinessModel: z.string().optional(),
  detectedFrameworks: z.array(z.string()).optional(),
});

export async function GET(request: Request, { params }: { params: { id: string } }) {
  try {
    const { userId, supabase } = await authenticateRequest(request);
    const { data, error } = await supabase.from("projects").select("*").eq("id", params.id).single();
    if (error || !data || data.user_id !== userId) throw new Error("forbidden: project not found for user");
    return ok({ project: data });
  } catch (err) {
    return failFrom(err);
  }
}

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  try {
    const { userId, supabase } = await authenticateRequest(request);
    const existing = await supabase.from("projects").select("user_id").eq("id", params.id).single();
    if (existing.error || !existing.data || existing.data.user_id !== userId) throw new Error("forbidden");
    const body = patchSchema.parse(await request.json());
    const { data, error } = await supabase
      .from("projects")
      .update({
        ...(body.name ? { name: body.name } : {}),
        ...(body.inferredBusinessModel ? { inferred_business_model: body.inferredBusinessModel } : {}),
        ...(body.detectedFrameworks ? { detected_frameworks: body.detectedFrameworks } : {}),
      })
      .eq("id", params.id)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return ok({ project: data });
  } catch (err) {
    return failFrom(err);
  }
}
