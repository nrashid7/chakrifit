import { z } from "zod";

const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();

export const ResumeSchema = z.object({
  full_name: optionalText(140),
  dob: optionalText(10)
    .refine((value) => !value || /^\d{4}-\d{2}-\d{2}$/.test(value), "Use YYYY-MM-DD")
    .describe("YYYY-MM-DD if known"),
  age: z.number().int().min(14).max(100).nullable().optional(),
  location: optionalText(160),
  skills: z.array(z.string().trim().min(1).max(80)).max(40).default([]),
  education: z
    .array(
      z.object({
        degree: optionalText(80),
        subject: optionalText(120),
        institution: optionalText(160),
        graduation_year: z.number().int().min(1950).max(2100).nullable().optional(),
      }),
    )
    .max(30)
    .default([]),
  experience: z
    .array(
      z.object({
        title: optionalText(140),
        company: optionalText(160),
        years: z.number().min(0).max(60).nullable().optional(),
      }),
    )
    .max(40)
    .default([]),
});

export const SaveProfileSchema = ResumeSchema.extend({
  resume_path: z.string().trim().max(500).nullable().optional(),
  extracted_resume_text: z.string().max(50_000).nullable().optional(),
  parsed_json: z.unknown().optional(),
});

export type ParsedResumeData = z.infer<typeof ResumeSchema>;
