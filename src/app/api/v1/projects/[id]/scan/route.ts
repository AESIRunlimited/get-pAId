import { authenticateRequest } from "@/lib/auth";
import { ok, failFrom } from "@/lib/response";
import { startScanSchema } from "@/lib/types";
import { scanFiles, detectFrameworks, fetchGithubRepoFiles } from "@/lib/scanner/scanner";

export async function POST(request: Request, { params }: { params: { id: string } }) {
  try {
    const { userId, supabase } = await authenticateRequest(request);
    const project = await supabase.from("projects").select("user_id, source_type, source_ref, snapshot_files").eq("id", params.id).single();
    if (project.error || !project.data || project.data.user_id !== userId) throw new Error("forbidden");
    const proj = project.data;

    const body = startScanSchema.parse(await request.json().catch(() => ({})));
    const repo = body.githubRepo ?? (proj.source_type === "github_repo" ? proj.source_ref?.split("@")[0] : undefined);

    let files = body.files ?? [];
    if (proj.source_type === "snapshot" && !files.length) {
      files = (proj.snapshot_files ?? []) as { path: string; content: string }[];
    } else if (repo) {
      const fetched = await fetchGithubRepoFiles(repo, body.branch);
      files = fetched.files;
    }
    if (files.length === 0) throw new Error("No source files to scan: connect a GitHub repo or upload a snapshot");

    const frameworks = detectFrameworks(files);
    const result = scanFiles(files, frameworks);

    const { data: scanRun, error } = await supabase
      .from("scan_runs")
      .insert({
        project_id: params.id,
        user_id: userId,
        status: "completed",
        file_count: result.fileCount,
        scanned_paths: result.scannedPaths.slice(0, 500),
        stripe_sdk_version: result.stripeSdkVersion,
        stripe_api_version: result.stripeApiVersion,
        signals: result.signals,
        gaps: result.gaps,
        findings: result.findings,
        completed_at: new Date().toISOString(),
      })
      .select()
      .single();
    if (error) throw new Error(error.message);

    await supabase
      .from("projects")
      .update({ detected_frameworks: frameworks, inferred_business_model: inferBusinessModel(result) })
      .eq("id", params.id);

    return ok({ scanRun: { id: scanRun.id, ...result } });
  } catch (err) {
    return failFrom(err);
  }
}

export async function GET(request: Request, { params }: { params: { id: string } }) {
  try {
    const { userId, supabase } = await authenticateRequest(request);
    const project = await supabase.from("projects").select("user_id").eq("id", params.id).single();
    if (project.error || !project.data || project.data.user_id !== userId) throw new Error("forbidden");
    const scan = (await supabase.from("scan_runs").select("*").eq("project_id", params.id).order("created_at", { ascending: false }).limit(1)).data?.[0] ?? null;
    return ok({ scan });
  } catch (err) {
    return failFrom(err);
  }
}

function inferBusinessModel(result: ReturnType<typeof scanFiles>): string {
  const s = result.signals;
  if (s.hasSubscriptions) return "subscriptions";
  if (s.hasCheckoutSession) return "one_time";
  return "unknown";
}
