import {
  buildJobLandmarkRequest,
  buildResumeLandmarkRequest,
  mapJobLandmarkResponse,
  mapResumeLandmarkResponse,
  type JobExtractionContext,
  type LandmarkExtractionRequest,
  type LandmarkExtractionResponse,
} from "./landmark";
import type { ExtractionAudit, ExtractionUsage } from "./circular-requirements";
import type { ParsedResumeData } from "./resume.schemas";

const LANDMARK_BASE_URL = "https://api.landbase.com/inference";
const DEFAULT_MODEL = "landmark-1";
const MAX_TIMEOUT_MS = 300_000;

export class LandmarkConfigurationError extends Error {
  constructor(message = "LANDMARK_API_KEY is not configured") {
    super(message);
    this.name = "LandmarkConfigurationError";
  }
}

export class LandmarkApiError extends Error {
  status: number | null;
  code: string;
  uncertain: boolean;
  requestId: string | null;
  modelsRequestId: string | null;
  retryAfterSeconds: number | null;

  constructor({
    message,
    status = null,
    code = "landmark_request_failed",
    uncertain = false,
    requestId = null,
    modelsRequestId = null,
    retryAfterSeconds = null,
  }: {
    message: string;
    status?: number | null;
    code?: string;
    uncertain?: boolean;
    requestId?: string | null;
    modelsRequestId?: string | null;
    retryAfterSeconds?: number | null;
  }) {
    super(message);
    this.name = "LandmarkApiError";
    this.status = status;
    this.code = code;
    this.uncertain = uncertain;
    this.requestId = requestId;
    this.modelsRequestId = modelsRequestId;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function timeoutMs(): number {
  const parsed = Number(process.env.LANDMARK_REQUEST_TIMEOUT_MS);
  if (!Number.isFinite(parsed) || parsed <= 0) return 120_000;
  return Math.min(MAX_TIMEOUT_MS, Math.max(10_000, Math.round(parsed)));
}

function modelId(): string {
  return process.env.LANDMARK_MODEL?.trim() || DEFAULT_MODEL;
}

function responseErrorCode(body: unknown): string {
  if (!body || typeof body !== "object" || Array.isArray(body)) return "landmark_request_failed";
  const record = body as Record<string, unknown>;
  if (typeof record.error === "string" && record.error.trim()) return record.error.trim();
  if (typeof record.detail === "string" && record.detail.trim()) return record.detail.trim();
  if (record.detail && typeof record.detail === "object" && !Array.isArray(record.detail)) {
    const detail = record.detail as Record<string, unknown>;
    if (typeof detail.code === "string" && detail.code.trim()) return detail.code.trim();
  }
  return "landmark_request_failed";
}

function outcomeIsUncertain(status: number, code: string): boolean {
  if (status === 504) return true;
  if (status === 502) {
    return code !== "backend_credentials_rejected" && code !== "models upstream redirected";
  }
  return (
    status === 503 &&
    ["backend_unavailable", "model_execution_unavailable", "usage_commit_unavailable"].includes(
      code,
    )
  );
}

function parseRetryAfter(value: string | null): number | null {
  if (!value) return null;
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
}

async function latestLandmarkResponse(response: Response): Promise<unknown> {
  const bodyText = await response.text();
  if (!bodyText) return null;
  try {
    return JSON.parse(bodyText);
  } catch {
    return { message: bodyText.slice(0, 500) };
  }
}

async function callLandmark(request: LandmarkExtractionRequest): Promise<{
  response: LandmarkExtractionResponse;
  requestId: string | null;
  modelsRequestId: string | null;
}> {
  const apiKey = process.env.LANDMARK_API_KEY?.trim();
  if (!apiKey) throw new LandmarkConfigurationError();

  let response: Response;
  try {
    response = await fetch(`${LANDMARK_BASE_URL}/extractions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(timeoutMs()),
    });
  } catch (error) {
    const isTimeout = error instanceof Error && error.name === "TimeoutError";
    throw new LandmarkApiError({
      message: isTimeout
        ? "Landmark extraction timed out before a response was received."
        : "Landmark could not be reached.",
      code: isTimeout ? "client_timeout" : "network_error",
      uncertain: true,
    });
  }

  const requestId = response.headers.get("x-request-id");
  const modelsRequestId = response.headers.get("x-models-request-id");
  const body = await latestLandmarkResponse(response);

  if (!response.ok) {
    const code = responseErrorCode(body);
    const diagnosticIds = [
      requestId ? `request_id=${requestId}` : null,
      modelsRequestId ? `models_request_id=${modelsRequestId}` : null,
    ].filter(Boolean);
    throw new LandmarkApiError({
      message: `Landmark extraction failed (${response.status} ${code})${diagnosticIds.length ? ` [${diagnosticIds.join(", ")}]` : ""}.`,
      status: response.status,
      code,
      uncertain: outcomeIsUncertain(response.status, code),
      requestId,
      modelsRequestId,
      retryAfterSeconds: parseRetryAfter(response.headers.get("retry-after")),
    });
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new LandmarkApiError({
      message: "Landmark returned an unreadable response.",
      status: response.status,
      code: "invalid_response",
      uncertain: true,
      requestId,
      modelsRequestId,
    });
  }

  return {
    response: body as LandmarkExtractionResponse,
    requestId,
    modelsRequestId,
  };
}

function usageFromResponse(value: unknown): ExtractionUsage | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const usage = value as Record<string, unknown>;
  const number = (key: string) =>
    typeof usage[key] === "number" && Number.isFinite(usage[key]) ? (usage[key] as number) : 0;
  return {
    input_tokens: number("input_tokens"),
    cached_input_tokens: number("cached_input_tokens"),
    output_tokens: number("output_tokens"),
  };
}

export async function extractResumeWithLandmark(text: string): Promise<ParsedResumeData> {
  const request = buildResumeLandmarkRequest(text, modelId());
  const { response } = await callLandmark(request);
  if (!response.answers || typeof response.answers !== "object") {
    throw new LandmarkApiError({
      message: "Landmark returned no extraction answers.",
      code: "missing_answers",
      uncertain: false,
    });
  }
  return mapResumeLandmarkResponse(text, response);
}

export async function extractJobRequirementsWithLandmark(
  text: string,
  context: JobExtractionContext,
) {
  const model = modelId();
  const request = buildJobLandmarkRequest(text, context, model);
  const { response, requestId, modelsRequestId } = await callLandmark(request);
  if (!response.answers || typeof response.answers !== "object") {
    throw new LandmarkApiError({
      message: "Landmark returned no extraction answers.",
      code: "missing_answers",
      uncertain: false,
    });
  }

  const audit: ExtractionAudit = {
    provider: "landmark",
    model: response.model ?? model,
    model_release: response.model_release ?? null,
    request_id: requestId,
    models_request_id: modelsRequestId ?? response.id ?? null,
    usage: usageFromResponse(response.usage),
  };

  return mapJobLandmarkResponse(text, response, context, audit);
}
