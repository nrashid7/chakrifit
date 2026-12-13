import { describe, expect, it } from "vitest";
import {
  resolveTeletalkDocumentUrl,
  safeHttpUrl,
  TeletalkDetailSchema,
  TeletalkListJobSchema,
} from "./teletalk";

const listFixture = {
  id: 15683,
  job_title: "Office Sahayok",
  job_title_bn: "অফিস সহায়ক",
  job_id: "GJOB15683",
  application_site: "http://dckc.teletalk.com.bd/dckc_2024_2026/",
  vacancy: "12",
  vacancy_not_specific: false,
  published_date: "2026-12-13T04:00:00Z",
  deadline_date: "2027-01-02T10:00:00Z",
  organization_id: 436,
  created_at: "2026-12-10T07:09:37.524Z",
  job_utilities_govtorganization: {
    id: 436,
    name: "DC Office khagrachhari ( DCKC )",
    name_bn: null,
    short_name: "DCKC",
    website: "http://www.khagrachhari.gov.bd/",
  },
};

describe("Teletalk source adapter", () => {
  it("validates the live listing response shape", () => {
    const job = TeletalkListJobSchema.parse(listFixture);
    expect(job.id).toBe(15683);
    expect(job.job_utilities_govtorganization?.name).toContain("DC Office");
  });

  it("validates official detail metadata", () => {
    const detail = TeletalkDetailSchema.parse({
      ...listFixture,
      min_age: 18,
      max_age: 32,
      advertisement_no: "05.42.4600.000.014.11.0128.26-1261",
      advertisement_file: "public/uploads/governments/jobs/advertisement-1796886577495.pdf",
      status: 5,
    });
    expect(detail.max_age).toBe(32);
    expect(detail.status).toBe(5);
  });

  it("accepts public detail payloads without a top-level organization_id", () => {
    const { organization_id: _organizationId, ...detailWithoutOrganizationId } = listFixture;
    const detail = TeletalkDetailSchema.parse({
      ...detailWithoutOrganizationId,
      advertisement_file: "public/uploads/governments/jobs/example.pdf",
    });

    expect(detail.organization_id).toBeUndefined();
    expect(detail.job_utilities_govtorganization?.id).toBe(436);
  });

  it("resolves relative Teletalk document paths to the official media host", () => {
    expect(
      resolveTeletalkDocumentUrl("public/uploads/governments/jobs/advertisement-1796886577495.pdf"),
    ).toBe(
      "https://alljobs.teletalk.com.bd/media/public/uploads/governments/jobs/advertisement-1796886577495.pdf",
    );
  });

  it("rejects non-HTTP external URLs", () => {
    expect(safeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(safeHttpUrl("data:text/html,hello")).toBeNull();
    expect(safeHttpUrl("https://example.gov.bd/apply")).toBe("https://example.gov.bd/apply");
  });
});
