import { runCron } from "@/lib/cron/run";
import { logger } from "@/lib/logger";
import { runProofRetention, runReplacedProofDeletion } from "@/lib/sar/proof-retention";

// Daily (vercel.json crons): deletes the proof documents of rejected and
// withdrawn SAR orgs once due, and each file a resubmission replaced, unless a
// retention hold is open (lib/sar/proof-retention.ts, AvServ plan 81 P5).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(req: Request) {
  return runCron(req, "sar_proof_retention", async () => {
    const now = new Date();
    const summary = await runProofRetention(now);
    const replaced = await runReplacedProofDeletion(now);
    logger.info({ event: "cron.sar_proof_retention.done", ...summary, replaced });
    return { ok: true, body: { ...summary, replaced } };
  });
}
