export function openApiSpec() {
  const envelope = (schemaName: string) => ({
    type: "object" as const,
    required: ["ok"],
    properties: {
      ok: { type: "boolean" as const },
      data: { $ref: `#/components/schemas/${schemaName}` },
      error: { $ref: "#/components/schemas/ApiError" },
    },
  });

  return {
    openapi: "3.1.0",
    info: {
      title: "GET pAId API",
      version: "1.0.0",
      description: "Mobile-ready control-plane API for GET pAId. All endpoints require Authorization: Bearer <supabase-jwt> except the Stripe webhook receiver.",
    },
    servers: [{ url: "/api/v1" }],
    paths: {
      "/projects": {
        get: { summary: "List projects", security: [{ bearerAuth: [] }], responses: { "200": { description: "OK", content: { "application/json": { schema: envelope("ProjectList") } } } } },
        post: { summary: "Create project", security: [{ bearerAuth: [] }], requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/ProjectInput" } } } }, responses: { "200": { description: "Created", content: { "application/json": { schema: envelope("Project") } } } } },
      },
      "/projects/{id}": {
        get: { summary: "Get project", security: [{ bearerAuth: [] }], parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "OK", content: { "application/json": { schema: envelope("Project") } } } } },
        patch: { summary: "Update project", security: [{ bearerAuth: [] }], parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "OK" } } },
      },
      "/projects/{id}/intake/answers": {
        put: { summary: "Auto-save questionnaire answers (batch upsert)", security: [{ bearerAuth: [] }], parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "Resolution + fee estimate", content: { "application/json": { schema: envelope("IntakeResolution") } } } } },
      },
      "/projects/{id}/intake/plan": {
        post: { summary: "Generate unified plan from intake + latest scan", security: [{ bearerAuth: [] }], parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "Unified plan", content: { "application/json": { schema: envelope("UnifiedPlan") } } } } },
      },
      "/projects/{id}/scan": {
        post: { summary: "Start deterministic repo/snapshot scan", security: [{ bearerAuth: [] }], parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "Scan result", content: { "application/json": { schema: envelope("ScanResult") } } } } },
        get: { summary: "Latest scan", security: [{ bearerAuth: [] }], parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "Scan result" } } },
      },
      "/projects/{id}/approvals": {
        get: { summary: "Approval queue", security: [{ bearerAuth: [] }], parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "Action items" } } },
        post: { summary: "Approve/reject action items", security: [{ bearerAuth: [] }], parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "Updated items" } } },
      },
      "/projects/{id}/executions": {
        post: { summary: "Start execution batch for approved items", security: [{ bearerAuth: [] }], parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "Batch", content: { "application/json": { schema: envelope("ExecutionBatch") } } } } },
        get: { summary: "List batches", security: [{ bearerAuth: [] }], parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "Batches" } } },
      },
      "/executions/{batchId}/stream": {
        get: { summary: "SSE step-log stream", security: [{ bearerAuth: [] }], parameters: [{ name: "batchId", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "text/event-stream" } } },
      },
      "/executions/{batchId}/retry": {
        post: { summary: "Retry failed steps", security: [{ bearerAuth: [] }], parameters: [{ name: "batchId", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "Batch restarted" } } },
      },
      "/executions/{batchId}/patch": {
        get: { summary: "Download .patch bundle markdown", security: [{ bearerAuth: [] }], parameters: [{ name: "batchId", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "text/markdown" } } },
      },
      "/stripe/oauth/start": {
        post: { summary: "Build Stripe Connect authorize URL", security: [{ bearerAuth: [] }], responses: { "200": { description: "Authorize URL" } } },
      },
      "/stripe/oauth/deauthorize": {
        post: { summary: "Revoke and delete connection", security: [{ bearerAuth: [] }], responses: { "200": { description: "Revoked" } } },
      },
      "/billing/checkout": {
        post: { summary: "Create self-billing Checkout Session", security: [{ bearerAuth: [] }], responses: { "200": { description: "Checkout URL" } } },
      },
      "/billing/portal": {
        post: { summary: "Create Billing Portal session", security: [{ bearerAuth: [] }], responses: { "200": { description: "Portal URL" } } },
      },
      "/webhooks/stripe": {
        post: { summary: "Stripe webhook receiver (signature-verified, deduplicated)", security: [], responses: { "200": { description: "Processed" } } },
      },
      "/openapi.json": {
        get: { summary: "This document", security: [], responses: { "200": { description: "OpenAPI spec" } } },
      },
    },
    components: {
      securitySchemes: { bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" } },
      schemas: {
        ApiError: { type: "object", properties: { code: { type: "string" }, message: { type: "string" } } },
        Project: { type: "object", properties: { id: { type: "string", format: "uuid" }, name: { type: "string" }, source_type: { type: "string", enum: ["github_repo", "snapshot"] }, source_ref: { type: "string" }, detected_frameworks: { type: "array", items: { type: "string" } } } },
        ProjectList: { type: "array", items: { $ref: "#/components/schemas/Project" } },
        ProjectInput: { type: "object", required: ["name", "source_type"], properties: { name: { type: "string" }, source_type: { type: "string", enum: ["github_repo", "snapshot"] }, source_ref: { type: "string" } } },
        IntakeResolution: { type: "object", properties: { visibleQuestionIds: { type: "array", items: { type: "string" } }, features: { type: "array", items: { type: "string" } }, conflicts: { type: "array", items: { type: "object" } }, estimatedMinutes: { type: "number" } } },
        UnifiedPlan: { type: "object", properties: { id: { type: "string" }, summary: { type: "string" }, items: { type: "array", items: { type: "object" } } } },
        ScanResult: { type: "object", properties: { signals: { type: "object" }, gaps: { type: "array", items: { type: "object" } }, findings: { type: "array", items: { type: "object" } } } },
        ExecutionBatch: { type: "object", properties: { id: { type: "string" }, status: { type: "string", enum: ["queued", "running", "completed", "failed", "cancelled"] }, livemode: { type: "boolean" }, totalSteps: { type: "number" } } },
      },
    },
  };
}
