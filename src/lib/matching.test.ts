import { describe, expect, it } from "vitest";
import { computeMatch, type JobRequirements, type ParsedProfile } from "./matching";

const profile: ParsedProfile = {
  dob: "1998-01-15",
  age: 28,
  education: [{ degree: "Bachelor", subject: "Computer Science" }],
  experience: [{ title: "Assistant", years: 2 }],
  skills: ["Microsoft Excel", "Data Entry"],
};

const completeRequirements: JobRequirements = {
  requirements_status: "parsed",
  confidence: 0.95,
  min_age: 18,
  max_age: 32,
  required_degrees: ["Bachelor"],
  min_experience_years: 0,
};

describe("computeMatch", () => {
  it("returns eligible only when known mandatory requirements are met", () => {
    const result = computeMatch(profile, completeRequirements);

    expect(result.status).toBe("eligible");
    expect(result.reasons.negatives).toEqual([]);
    expect(result.reasons.missing).toEqual([]);
  });

  it("does not award eligibility when requirements are missing", () => {
    const result = computeMatch(profile, {
      requirements_status: "unknown",
    });

    expect(result.status).toBe("insufficient_information");
    expect(result.status).not.toBe("eligible");
  });

  it("returns not eligible for a confirmed age disqualifier", () => {
    const result = computeMatch(profile, {
      ...completeRequirements,
      max_age: 25,
    });

    expect(result.status).toBe("not_eligible");
    expect(result.reasons.negatives.join(" ")).toContain("maximum 25");
  });

  it("keeps partial extraction as potentially eligible, not confirmed eligible", () => {
    const result = computeMatch(profile, {
      ...completeRequirements,
      requirements_status: "partial",
    });

    expect(result.status).toBe("potentially_eligible");
  });

  it("asks for verification when age data is missing", () => {
    const result = computeMatch({ ...profile, dob: null, age: null }, completeRequirements);

    expect(result.status).toBe("needs_verification");
    expect(result.reasons.missing.join(" ")).toContain("date of birth");
  });

  it("calculates age against an explicit circular cutoff", () => {
    const result = computeMatch(
      { ...profile, dob: "1996-07-01", age: null },
      {
        ...completeRequirements,
        max_age: 29,
        age_cutoff_date: "2026-06-30",
      },
    );

    expect(result.status).toBe("eligible");
    expect(result.reasons.assumptions.join(" ")).toContain("2026-06-30");
  });

  it("treats preferred skills as preferences rather than disqualifiers", () => {
    const result = computeMatch(profile, {
      ...completeRequirements,
      preferred_skills: ["Accounting"],
    });

    expect(result.status).toBe("eligible");
    expect(result.requirements.find((item) => item.key === "skills")?.status).toBe("preference");
  });

  it("flags unstructured circular conditions for manual verification", () => {
    const result = computeMatch(profile, {
      ...completeRequirements,
      district_restrictions: "Only candidates from Khulna division",
    });

    expect(result.status).toBe("needs_verification");
    expect(result.reasons.verification.join(" ")).toContain("District");
  });
});
