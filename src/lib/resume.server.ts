import { generateText, Output } from "ai";

import { createResumeModel } from "./ai-gateway.server";
import { ResumeSchema, type ParsedResumeData } from "./resume.schemas";

const SYSTEM =
  "You extract structured profile data from resumes for a Bangladesh government job matching platform. " +
  "Handle both English and Bangla content. For degrees, use simple labels like 'Bachelor', 'Master', 'Diploma', 'HSC', 'SSC'. " +
  "For dob use YYYY-MM-DD only if explicitly stated. Compute age from dob if possible. " +
  "Return clean lowercase subject names. Years of experience: sum of full-time roles in years (decimals OK). " +
  "Respond with ONLY the JSON object matching the schema, no prose, no markdown.";

export async function parseResumeTextWithAi(text: string): Promise<ParsedResumeData> {
  const { output } = await generateText({
    model: createResumeModel(),
    output: Output.object({ schema: ResumeSchema }),
    system: SYSTEM,
    prompt: `Extract structured data from this resume:\n\n${text}`,
    maxOutputTokens: 4096,
  });
  return output;
}
