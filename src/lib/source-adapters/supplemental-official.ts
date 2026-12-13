import type { Database } from "@/integrations/supabase/types";

const RUB_CAREER_PAGE = "https://rub.ac.bd/about-us.php?page=job-circular";
const RUB_LECTURER_CIRCULAR = "https://rub.ac.bd/assets/files/about/207_2039.pdf";
const CIRCULARBD_GARMENTS = "https://circularbd.net/all-garments-and-textile-job-opportunities-2026/";
type JobRow = Database["public"]["Tables"]["jobs"]["Row"];

type SupplementalJobInput = {
  id: string;
  title: string;
  organization: string;
  source: string;
  sourcePublishedDate: string;
  deadline: string;
  applicationUrl: string;
  circularUrl: string;
  salary?: string;
  vacancy?: number;
  ageLimit?: { min_age: number | null; max_age: number | null };
  requiredDegrees?: string[];
  requiredSubjects?: string[];
  note: string;
  sourceVerified?: boolean;
  sourceDiscoveryUrl?: string;
};

const supplementalJobs: SupplementalJobInput[] = [
  {
    id: "bangladesh-bank:2026-90:assistant-director",
    title: "Assistant Director (General)",
    organization: "Bangladesh Bank",
    source: "bangladesh_bank",
    sourcePublishedDate: "2026-11-26",
    deadline: "2026-12-27",
    applicationUrl: "https://erecruitment.bb.org.bd/",
    circularUrl: "https://erecruitment.bb.org.bd/career/20261126_bb_90_1795696310.pdf",
    salary: "BDT 44,000–105,900 · Grade 9",
    vacancy: 150,
    note: "Circular 90/2026. Verify degree, age, fee, and payment deadlines in the official notice; the official PDF requires a human verification step for automated access.",
    sourceVerified: false,
  },
  ...[
    { id: "geebee-hr-admin", title: "Human Resources and Administration", organization: "Geebee (Bangladesh) Limited", deadline: "2026-12-19", vacancy: 28 },
    { id: "kido-finance-operations-director", title: "Director — Finance and Operations", organization: "Kido Dhaka Co. Limited", deadline: "2026-12-20", vacancy: 1 },
    { id: "sgwicus-production-technician", title: "Production Technician", organization: "SGwicus (BD) Limited", deadline: "2026-12-19", vacancy: 2 },
    { id: "kotiti-textile-manager", title: "Laboratory Textile Manager", organization: "KOTITI Bangladesh Limited", deadline: "2026-12-24", vacancy: 1 },
    { id: "golden-chang-technicians", title: "Technician roles: stitching, cutting, lasting, maintenance, production, and PMC", organization: "Golden Chang Shoes (BD) Limited", deadline: "2026-12-16", vacancy: 14 },
    { id: "urmi-product-design-head", title: "Head of Product Design and Development", organization: "Urmi Garments Limited", deadline: "2026-12-23", vacancy: 1 },
    { id: "sewtech-quality-gm", title: "General Manager — Quality and Technical", organization: "Sewtech Fashions Limited", deadline: "2026-12-18", vacancy: 1 },
    { id: "mas-multiple-openings", title: "Multiple openings across 32 categories", organization: "MAS Intimates Bangladesh / MAS Sumatra 2", deadline: "2026-12-15", vacancy: 73 },
    { id: "kaniz-technical-gm", title: "General Manager — Technical", organization: "Kaniz Garments Limited", deadline: "2026-12-23", vacancy: 1 },
    { id: "ckdl-merchandising-manager", title: "Divisional Merchandising Manager", organization: "Croyden-Kowloon Designs Limited", deadline: "2026-12-21", vacancy: 2 },
    { id: "sq-birichina-operations-gm", title: "General Manager — Operations", organization: "SQ Birichina Limited", deadline: "2026-12-19", vacancy: 1 },
    { id: "shanta-operations-sgm", title: "Senior General Manager — Operations", organization: "Shanta Industries Limited", deadline: "2026-12-15", vacancy: 1 },
    { id: "refat-production-technician", title: "Production Technician", organization: "Refat Garments Limited", deadline: "2026-12-18", vacancy: 2 },
    { id: "pakiza-quality-gm", title: "General Manager — Quality and Technical", organization: "Pakiza Knit Composite Limited", deadline: "2026-12-17", vacancy: 1 },
    { id: "hameem-rd-manager", title: "Senior Manager — Research and Development", organization: "Ha-Meem Textiles Limited", deadline: "2026-12-15", vacancy: 1 },
    { id: "apex-manager-supervisor", title: "Manager and Supervisor", organization: "Apex Footwear Limited", deadline: "2026-12-14", vacancy: 3 },
  ].map((role) => ({
    id: `circularbd:2026:${role.id}`,
    title: role.title,
    organization: role.organization,
    source: "circularbd",
    sourcePublishedDate: "2026-12-13",
    deadline: role.deadline,
    applicationUrl: "",
    circularUrl: CIRCULARBD_GARMENTS,
    vacancy: role.vacancy,
    note: `CircularBD reports ${role.vacancy} ${role.vacancy === 1 ? "vacancy" : "vacancies"}. This is a discovery listing, not the employer's notice. Open the linked circular and confirm the role, requirements, application method, and deadline with the employer before applying.`,
    sourceVerified: false,
    sourceDiscoveryUrl: CIRCULARBD_GARMENTS,
  })),
  ...[
    { slug: "section-officer", title: "Section Officer", vacancy: 4, salary: "BDT 44,000–105,900 · Grade 9" },
    { slug: "administrative-officer", title: "Administrative Officer", vacancy: 4, salary: "BDT 32,000–77,300 · Grade 10" },
    { slug: "po-to-vice-chancellor", title: "Personal Officer to the Vice-Chancellor", vacancy: 1, salary: "BDT 32,000–77,300 · Grade 10" },
    { slug: "auditor", title: "Auditor", vacancy: 1, salary: "BDT 25,000–60,500 · Grade 11" },
    { slug: "office-assistant-computer-typist", title: "Office Assistant-cum-Computer Typist", vacancy: 3, salary: "BDT 21,900–52,900 · Grade 16" },
    { slug: "docket-rider", title: "Docket Rider", vacancy: 1, salary: "BDT 21,900–52,900 · Grade 16" },
    { slug: "female-cook", title: "Cook (Female)", vacancy: 1, salary: "BDT 21,000–50,900 · Grade 18", ageLimit: { min_age: null, max_age: 40 } },
    { slug: "office-support-staff", title: "Office Support Staff", vacancy: 1, salary: "BDT 20,000–48,400 · Grade 20" },
    { slug: "messenger", title: "Messenger", vacancy: 1, salary: "BDT 20,000–48,400 · Grade 20" },
    { slug: "security-guard", title: "Security Guard", vacancy: 9, salary: "BDT 20,000–48,400 · Grade 20" },
    { slug: "cleaner", title: "Cleaner", vacancy: 4, salary: "BDT 20,000–48,400 · Grade 20" },
    { slug: "sweeper", title: "Sweeper", vacancy: 1, salary: "BDT 20,000–48,400 · Grade 20" },
  ].map((role) => ({
    id: `rabindra-university:2026:staff:${role.slug}`,
    title: role.title,
    organization: "Rabindra University, Bangladesh",
    source: "rabindra_university",
    sourcePublishedDate: "2026-12-08",
    deadline: "2026-12-23",
    applicationUrl: RUB_CAREER_PAGE,
    circularUrl: RUB_CAREER_PAGE,
    salary: role.salary,
    vacancy: role.vacancy,
    ageLimit: role.ageLimit ?? { min_age: null, max_age: 32 },
    note: "Download the official application form and check the circular for post-specific requirements. Apply by post or in person.",
  })),
  ...[
    { slug: "bengali", title: "Lecturer — Bengali", vacancy: 2, subject: "Bengali" },
    { slug: "sociology", title: "Lecturer — Sociology", vacancy: 2, subject: "Sociology" },
    { slug: "economics", title: "Lecturer — Economics", vacancy: 2, subject: "Economics" },
    { slug: "management", title: "Lecturer — Management", vacancy: 2, subject: "Management" },
    { slug: "music", title: "Lecturer — Music", vacancy: 2, subject: "Music" },
    {
      slug: "general-education",
      title: "Lecturer — General Education (English, Statistics, or Computer Science and Engineering)",
      vacancy: 3,
      subject: "English, Statistics, or Computer Science and Engineering",
    },
  ].map((role) => ({
    id: `rabindra-university:2026:lecturer:${role.slug}`,
    title: role.title,
    organization: "Rabindra University, Bangladesh",
    source: "rabindra_university",
    sourcePublishedDate: "2026-12-03",
    deadline: "2026-12-23",
    applicationUrl: RUB_CAREER_PAGE,
    circularUrl: RUB_LECTURER_CIRCULAR,
    salary: "BDT 44,000–105,900 · Grade 9",
    vacancy: role.vacancy,
    requiredDegrees: ["Bachelor", "Master"],
    requiredSubjects: [role.subject],
    note: "Verify subject-specific degree and GPA requirements in the official circular. Apply by post or in person.",
  })),
];

export function listSupplementalOfficialJobs(): JobRow[] {
  const now = new Date().toISOString();
  const today = now.slice(0, 10);

  return supplementalJobs
    .filter((job) => job.deadline >= today)
    .map((job) => ({
      id: job.id,
      external_job_id: job.id,
      title: job.title,
      title_bn: null,
      organization: job.organization,
      organization_id: null,
      organization_name_bn: null,
      source: job.source,
      source_published_date: job.sourcePublishedDate,
      source_status: job.sourceVerified === false ? "needs_official_review" : "active",
      source_document_url: job.circularUrl,
      application_url: job.applicationUrl,
      description: `${job.vacancy} ${job.vacancy === 1 ? "vacancy" : "vacancies"}. ${job.note}`,
      deadline: job.deadline,
      salary: job.salary ?? null,
      age_limit: job.ageLimit ?? { min_age: null, max_age: null },
      education_requirements: {
        required_degrees: job.requiredDegrees ?? [],
        required_subjects: job.requiredSubjects ?? [],
      },
      experience_requirements: {
        min_experience_years: null,
        preferred_skills: [],
      },
      circular_url: job.circularUrl,
      source_url: job.applicationUrl,
      parsed_json: {
        llm: {
          requirements_status: "unknown",
          vacancy: String(job.vacancy ?? ""),
          salary_scale: job.salary ?? null,
          application_deadline: job.deadline,
          application_url: job.applicationUrl,
          age_cutoff_date: null,
          parse_notes: job.note,
        },
        requirements_status: "unknown",
        enrichment_method: "curated_official_source",
        source_discovery_url:
          job.sourceDiscoveryUrl ??
          (job.source === "rabindra_university"
            ? RUB_CAREER_PAGE
            : "https://bdgovjobcircular.com/bangladesh-bank-assistant-director-job-circular-2026/"),
      },
      data_quality: {
        requirements_status: "unknown",
        extraction_method: "curated_official_source",
        source_verified: job.sourceVerified !== false,
      },
      is_active: true,
      last_checked_at: now,
      created_at: now,
      updated_at: now,
    }));
}

export function getSupplementalOfficialJob(id: string): JobRow | null {
  return listSupplementalOfficialJobs().find((job) => job.id === id) ?? null;
}
