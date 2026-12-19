import {
  extractResumeWithLandmark,
  LandmarkApiError,
  LandmarkConfigurationError,
} from "./landmark.server";
import { parseResumeTextDeterministically } from "./resume-rules";
import { ResumeSchema, type ParsedResumeData } from "./resume.schemas";

export async function parseResumeTextWithAi(text: string): Promise<ParsedResumeData> {
  const provider = process.env.RESUME_PARSER_PROVIDER?.trim().toLowerCase() || "rules";
  if (provider !== "landmark" || !process.env.LANDMARK_API_KEY?.trim()) {
    return parseResumeTextDeterministically(text);
  }

  try {
    const parsed = await extractResumeWithLandmark(text);
    return ResumeSchema.parse(parsed);
  } catch (error) {
    if (error instanceof LandmarkApiError) {
      console.error("[resume] Landmark extraction failed; using built-in rules", {
        status: error.status,
        code: error.code,
        uncertain: error.uncertain,
      });
      return parseResumeTextDeterministically(text);
    }
    if (error instanceof LandmarkConfigurationError) {
      return parseResumeTextDeterministically(text);
    }
    return parseResumeTextDeterministically(text);
  }
}
