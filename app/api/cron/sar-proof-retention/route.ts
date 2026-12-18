import { runCron } from "@/lib/cron/run";
import { logger } from "@/lib/logger";
import { runProofRetention } from "@/lib/sar/proof-retention";

// Daily (vercel.json crons): deletes the proof documents of rejected and
// withdrawn SAR orgs once due, unless a retention hold is open
// (lib/sar/proof-retention.ts, AvServ plan 81 P5).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(req: Request) {
  return runCron(req, "sar_proof_retention", async () => {
    const summary = await runProofRetention(new Date());
    logger.info({ event: "cron.sar_proof_retention.done", ...summary });
    return { ok: true, body: summary };
  });
}
