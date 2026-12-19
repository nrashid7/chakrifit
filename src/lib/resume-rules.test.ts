import assert from "node:assert/strict";
import test from "node:test";

import { parseResumeTextDeterministically } from "./resume-rules.ts";

test("deterministic resume parser extracts reviewable profile fields", () => {
  const resume = `
MD. Rahim Uddin
Email: rahim@example.com | Mobile: 01700000000
Date of Birth: 10/05/1998
Present Address: Dhaka, Bangladesh

Skills
MS Office, SQL, Communication, Problem Solving

Education
B.Sc. in Computer Science, University of Dhaka, 2021
HSC, Dhaka College, 2017

Experience
Software Engineer at Acme Ltd, 2021 - 2024
`;

  const parsed = parseResumeTextDeterministically(resume);
  assert.equal(parsed.full_name, "MD. Rahim Uddin");
  assert.equal(parsed.dob, "1998-05-10");
  assert.equal(parsed.location, "Dhaka");
  assert.ok(parsed.skills.includes("SQL"));
  assert.ok(parsed.skills.includes("MS Office"));
  assert.equal(parsed.education[0]?.degree, "Bachelor");
  assert.equal(parsed.education[0]?.subject, "Computer Science");
  assert.equal(parsed.education[0]?.institution, "University of Dhaka");
  assert.equal(parsed.education[0]?.graduation_year, 2021);
  assert.equal(parsed.experience[0]?.title, "Software Engineer");
  assert.equal(parsed.experience[0]?.company, "Acme Ltd");
  assert.equal(parsed.experience[0]?.years, 3);
});

test("deterministic resume parser handles Bengali digits and dates", () => {
  const parsed = parseResumeTextDeterministically(`
আদা রহমান
জন্ম তারিখ: ১০/০৫/২০০০
ঠিকানা: ঢাকা
দক্ষতা: এক্সেল, এসকিউএল
`);
  assert.equal(parsed.dob, "2000-05-10");
  assert.equal(parsed.location, "ঢাকা");
  assert.deepEqual(parsed.skills, ["এক্সেল", "এসকিউএল"]);
});
