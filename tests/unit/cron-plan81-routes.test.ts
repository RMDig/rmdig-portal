import { beforeEach, describe, expect, it, vi } from "vitest";

// The plan 81 cron routes: proof-document retention (with replaced files), the Monday legal-hold
// digest (P5) and the Participation Agreement check (P6). Each runs its job behind Vercel's bearer secret and
// answers 500, paging, when the run throws.

const h = vi.hoisted(() => ({
  env: { CRON_SECRET: "" as string | undefined },
  proof: vi.fn(),
  replaced: vi.fn(),
  digest: vi.fn(),
  agreement: vi.fn(),
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  sentry: { captureException: vi.fn(), captureMessage: vi.fn(), withMonitor: vi.fn(), flush: vi.fn() },
}));
vi.mock("@/lib/env", () => ({ env: h.env }));
vi.mock("@/lib/logger", () => ({ logger: h.log }));
vi.mock("@/lib/cron/record", () => ({ recordCronSuccess: vi.fn(), cronWatchMissed: vi.fn(async () => false) }));
vi.mock("@sentry/nextjs", () => h.sentry);
vi.mock("@/lib/sar/proof-retention", () => ({ runProofRetention: h.proof, runReplacedProofDeletion: h.replaced }));
vi.mock("@/lib/sar/legal-holds", () => ({ runLegalHoldDigest: h.digest }));
vi.mock("@/lib/sar/participation-agreement/reacceptance", () => ({ runAgreementReacceptanceCheck: h.agreement }));

import { GET as proofGET } from "@/app/api/cron/sar-proof-retention/route";
import { GET as digestGET } from "@/app/api/cron/sar-legal-hold-digest/route";
import { GET as agreementGET } from "@/app/api/cron/sar-agreement-check/route";

const SECRET = "r".repeat(64);
const req = (path: string, auth?: string) => new Request(`https://rmdig.ai/api/cron/${path}`, { headers: auth ? { authorization: auth } : {} });

beforeEach(() => {
  vi.clearAllMocks();
  h.sentry.withMonitor.mockImplementation((_slug: string, cb: () => unknown) => cb());
  h.sentry.flush.mockResolvedValue(true);
  h.env.CRON_SECRET = SECRET;
  h.proof.mockResolvedValue({ due: 1, orgsDeleted: 1, filesDeleted: 2, heldSkipped: 0, failed: 0, paged: 0, noClock: 0 });
  h.replaced.mockResolvedValue({ pending: 1, deleted: 1, heldSkipped: 0, failed: 0, paged: 0 });
  h.digest.mockResolvedValue({ digestDay: true, holds: 1, sent: 2, failed: 0 });
  h.agreement.mockResolvedValue({ currentVersion: 1, teams: 3, notAccepted: 1 });
});

describe.each([
  { path: "sar-proof-retention", GET: proofGET, run: () => h.proof, event: "cron.sar_proof_retention", body: { filesDeleted: 2, replaced: { deleted: 1 } } },
  { path: "sar-legal-hold-digest", GET: digestGET, run: () => h.digest, event: "cron.sar_legal_hold_digest", body: { sent: 2 } },
  { path: "sar-agreement-check", GET: agreementGET, run: () => h.agreement, event: "cron.sar_agreement_check", body: { notAccepted: 1 } },
])("GET /api/cron/$path", ({ path, GET, run, event, body }) => {
  it("runs with Vercel's bearer secret and answers the summary", async () => {
    const res = await GET(req(path, `Bearer ${SECRET}`));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject(body);
    expect(h.log.info).toHaveBeenCalledWith(expect.objectContaining({ event: `${event}.done` }));
  });
  it("refuses a wrong secret without running", async () => {
    expect((await GET(req(path, "Bearer nope"))).status).toBe(401);
    expect(run()).not.toHaveBeenCalled();
  });
  it("answers 500 and pages when the run fails", async () => {
    run().mockRejectedValue(new Error("db down"));
    expect((await GET(req(path, `Bearer ${SECRET}`))).status).toBe(500);
    expect(h.sentry.captureException).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({ tags: { event: `${event}.failed` } }));
  });
});
