import { z } from "zod";
import { authenticateRequest } from "@/lib/auth";
import { ok, failFrom } from "@/lib/response";
import { buildAuthorizeUrl } from "@/lib/stripe/oauth";

const startSchema = z.object({
  projectId: z.string().uuid(),
  livemode: z.boolean().default(false),
  platform: z.enum(["web", "android"]).default("web"),
  confirmLivemode: z.boolean().optional(),
});

export async function POST(request: Request) {
  try {
    const { userId, supabase } = await authenticateRequest(request);
    const body = startSchema.parse(await request.json());

    const project = await supabase.from("projects").select("user_id").eq("id", body.projectId).single();
    if (project.error || !project.data || project.data.user_id !== userId) throw new Error("forbidden");

    if (body.livemode && !body.confirmLivemode) {
      throw new Error("Live Mode connection requires confirmLivemode=true");
    }

    const { authorizeUrl, state } = buildAuthorizeUrl({ userId, projectId: body.projectId, livemode: body.livemode, platform: body.platform });
    return ok({ authorizeUrl, state, livemode: body.livemode });
  } catch (err) {
    return failFrom(err);
  }
}
