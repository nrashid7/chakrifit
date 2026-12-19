import assert from "node:assert/strict";
import test from "node:test";

import {
  buildJobLandmarkRequest,
  buildResumeLandmarkRequest,
  calculateAgeFromDob,
  mapJobLandmarkResponse,
  mapResumeLandmarkResponse,
  type LandmarkExtractionResponse,
} from "./landmark.ts";

test("age is calculated from date of birth on the birthday boundary", () => {
  assert.equal(calculateAgeFromDob("2000-12-18", new Date("2026-12-17")), 25);
  assert.equal(calculateAgeFromDob("2000-12-18", new Date("2026-12-18")), 26);
  assert.equal(calculateAgeFromDob("not-a-date"), null);
});

test("resume extraction maps typed values into the profile schema", () => {
  const state = [
    "Ada Rahman",
    "DOB: 2000-01-02",
    "Location: Dhaka",
    "Skills: SQL, React",
    "Education: BSc in Computer Science, University of Dhaka, 2022",
    "Experience: Software Engineer at Acme, Jan 2022 - Dec 2024",
  ].join("\n");
  const response: LandmarkExtractionResponse = {
    answers: {
      full_name: { status: "bound", value: "Ada Rahman" },
      date_of_birth: { status: "bound", value: "2000-01-02" },
      stated_age: { status: "missing", value: null },
      location: { status: "bound", value: "Dhaka" },
      skills: { status: "bound", value: ["SQL", "React"] },
      education: {
        status: "bound",
        value: [
          {
            degree: "BSc",
            subject: "Computer Science",
            institution: "University of Dhaka",
            graduation_year: 2022,
          },
        ],
      },
      experience: {
        status: "bound",
        value: [
          {
            title: "Software Engineer",
            company: "Acme",
            start_date: "2022-01-01",
            end_date: "2024-12-01",
            duration_years: null,
          },
        ],
      },
    },
  };

  const parsed = mapResumeLandmarkResponse(state, response);
  assert.equal(parsed.full_name, "Ada Rahman");
  assert.equal(parsed.dob, "2000-01-02");
  assert.equal(parsed.location, "Dhaka");
  assert.deepEqual(parsed.skills, ["SQL", "React"]);
  assert.equal(parsed.education[0]?.degree, "Bachelor");
  assert.equal(parsed.experience[0]?.years, 2.9);
  assert.equal(typeof parsed.age, "number");
});

test("job extraction keeps target-post requirements and evidence", () => {
  const state =
    "Assistant Engineer. Bachelor in Civil Engineering. Age limit 18 to 30 years. Salary Grade-10.";
  const response: LandmarkExtractionResponse = {
    model: "landmark-1",
    answers: {
      matched_post_title: { status: "bound", value: "Assistant Engineer" },
      required_degrees: { status: "bound", value: ["Bachelor"] },
      required_subjects: { status: "bound", value: ["Civil Engineering"] },
      min_age: { status: "bound", value: 18 },
      max_age: { status: "bound", value: 30 },
      salary_scale: { status: "bound", value: "Grade-10" },
      preferred_skills: { status: "bound", value: [] },
    },
  };

  const parsed = mapJobLandmarkResponse(state, response, {
    jobTitle: "Assistant Engineer",
    organization: "Public Works Department",
    advertisementNo: "12/2026",
  });
  assert.deepEqual(parsed.required_degrees, ["Bachelor"]);
  assert.deepEqual(parsed.required_subjects, ["Civil Engineering"]);
  assert.equal(parsed.min_age, 18);
  assert.equal(parsed.max_age, 30);
  assert.equal(parsed.post_match_confidence, 0.92);
  assert.equal(parsed.requirements_status, "parsed");
  assert.equal(parsed.extraction_provider, "landmark");
});

test("job extraction rejects an answer whose source evidence does not match", () => {
  const state = "Age limit 30 years.";
  const parsed = mapJobLandmarkResponse(
    state,
    {
      answers: {
        matched_post_title: { status: "bound", value: "Assistant Engineer" },
        max_age: {
          status: "bound",
          value: 30,
          span: [0, 5],
          binding: {
            selected: 0,
            candidates: [{ evidence: { start_idx: 0, end_idx: 5, text: "wrong" } }],
          },
        },
      },
    },
    { jobTitle: "Assistant Engineer" },
  );
  assert.equal(parsed.max_age, null);
  assert.equal(parsed.requirements_status, "unknown");
});

test("request builders use supported Landmark field types", () => {
  const resume = buildResumeLandmarkRequest("CV text");
  assert.equal(resume.model, "landmark-1");
  assert.equal(resume.state, "CV text");
  assert.equal(resume.fields.education.type, "list");

  const job = buildJobLandmarkRequest("Circular text", {
    jobTitle: "Assistant Engineer",
    organization: "Public Works Department",
  });
  assert.equal(job.fields.max_age.type, "number");
  assert.equal(job.fields.required_subjects.type, "list");
  assert.equal(job.state, "Circular text");
  assert.equal(JSON.stringify(job).includes('"type":"boolean"'), false);
});
