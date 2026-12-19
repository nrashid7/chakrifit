import assert from "node:assert/strict";
import test from "node:test";

import { computeMatch, type JobRequirements, type ParsedProfile } from "./matching.ts";

const baseProfile: ParsedProfile = {
  age: 25,
  education: [{ degree: "Bachelor", subject: "Computer Science" }],
  experience: [{ title: "Officer", company: "Example", years: 2 }],
  skills: ["SQL", "Writing"],
};

const baseRequirements: JobRequirements = {
  max_age: 30,
  min_age: 18,
  required_degrees: ["Bachelor"],
  required_subjects: ["Computer Science"],
  min_experience_years: 1,
  preferred_skills: ["SQL"],
};

test("unparsed circulars are not presented as eligible", () => {
  const result = computeMatch(baseProfile, {});
  assert.equal(result.status, "partial");
  assert.equal(result.score, 0);
  assert.match(result.reasons.negatives[0], /not been parsed/i);
});

test("metadata-only circulars cannot become eligible from an age range", () => {
  const result = computeMatch(baseProfile, {
    requirements_status: "unknown",
    min_age: 18,
    max_age: 32,
  });
  assert.equal(result.status, "partial");
  assert.equal(result.score, 0);
  assert.match(result.reasons.negatives[0], /not been parsed/i);
});

test("age-only circulars stay review-only even when marked parsed", () => {
  const result = computeMatch(baseProfile, {
    requirements_status: "parsed",
    min_age: 18,
    max_age: 32,
  });
  assert.equal(result.status, "partial");
  assert.equal(result.score, 0);
  assert.match(result.reasons.negatives[0], /only age information/i);
});

test("an empty profile subject never satisfies a required subject", () => {
  const result = computeMatch(
    { ...baseProfile, education: [{ degree: "Bachelor", subject: "" }] },
    baseRequirements,
  );
  assert.equal(result.status, "not_eligible");
  assert.ok(result.score <= 39);
  assert.ok(result.reasons.negatives.some((reason) => reason.includes("Required subject")));
});

test("missing required experience prevents an eligible status", () => {
  const result = computeMatch(
    { ...baseProfile, experience: [{ title: "Intern", company: "Example", years: 0 }] },
    baseRequirements,
  );
  assert.equal(result.status, "not_eligible");
  assert.ok(result.score <= 39);
  assert.ok(result.reasons.negatives.some((reason) => reason.includes("years experience")));
});

test("matching age, degree, subject, experience, and skills is eligible", () => {
  const result = computeMatch(baseProfile, baseRequirements);
  assert.equal(result.status, "eligible");
  assert.ok(result.score >= 90);
  assert.ok(result.reasons.positives.length >= 4);
});

test("age ranges enforce both minimum and maximum", () => {
  const tooYoung = computeMatch({ ...baseProfile, age: 17 }, baseRequirements);
  const tooOld = computeMatch({ ...baseProfile, age: 32 }, baseRequirements);
  assert.equal(tooYoung.status, "not_eligible");
  assert.equal(tooOld.status, "not_eligible");
});

test("degree names with punctuation normalize to the expected rank", () => {
  const result = computeMatch(
    {
      ...baseProfile,
      education: [{ degree: "B.Sc. Engineering", subject: "Civil Engineering" }],
    },
    {
      required_degrees: ["Bachelor"],
      required_subjects: ["Civil Engineering"],
    },
  );
  assert.notEqual(result.status, "not_eligible");
  assert.ok(result.reasons.positives.some((reason) => reason.includes("education level")));
});
