import assert from "node:assert/strict";
import test from "node:test";

import { extractCircularRequirementsDeterministically } from "./circular-rules.ts";

test("free circular rules extract common English and Bangla circular fields", () => {
  const text = `
Public Works Department
Assistant Engineer
Educational Qualification: B.Sc in Civil Engineering from any recognized university.
Age limit: 18 to 30 years as on 01 June 2025.
Experience: Minimum 2 years experience in civil works.
Pay Scale: Grade-10, 16,000-35,000 BDT.
Application Fee: 500 Taka.
Application Deadline: 30 June 2026.
Selection Process: Written test and viva.
Documents Required: NID, certificates.
`;

  const parsed = extractCircularRequirementsDeterministically(text, {
    jobTitle: "Assistant Engineer",
    organization: "Public Works Department",
    advertisementNo: "12/2026",
  });
  assert.equal(parsed.matched_post_title, "Assistant Engineer");
  assert.deepEqual(parsed.required_degrees, ["Bachelor"]);
  assert.deepEqual(parsed.required_subjects, ["Civil Engineering"]);
  assert.equal(parsed.min_age, 18);
  assert.equal(parsed.max_age, 30);
  assert.equal(parsed.min_experience_years, 2);
  assert.equal(parsed.grade, "Grade-10");
  assert.match(parsed.application_fee ?? "", /500/);
  assert.equal(parsed.application_deadline, "2026-06-30");
  assert.equal(parsed.requirements_status, "parsed");
  assert.equal(parsed.extraction_provider, "rules");
});

test("free circular rules preserve partial status when the exact post is unclear", () => {
  const parsed = extractCircularRequirementsDeterministically(
    "Age limit: maximum 30 years. Application fee: 200 Taka.",
    { jobTitle: "Unknown Post" },
  );
  assert.equal(parsed.matched_post_title, null);
  assert.equal(parsed.max_age, 30);
  assert.equal(parsed.requirements_status, "partial");
  assert.ok((parsed.post_match_confidence ?? 1) < 0.5);
});
