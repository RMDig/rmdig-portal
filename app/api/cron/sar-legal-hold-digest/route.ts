import { runCron } from "@/lib/cron/run";
import { logger } from "@/lib/logger";
import { runLegalHoldDigest } from "@/lib/sar/legal-holds";

// Daily (vercel.json crons), so the cron watch sees it run; on Mondays it
// emails every rmdig admin the open legal holds (lib/sar/legal-holds.ts,
// AvServ plan 81 D4).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(req: Request) {
  return runCron(req, "sar_legal_hold_digest", async () => {
    const summary = await runLegalHoldDigest(new Date());
    logger.info({ event: "cron.sar_legal_hold_digest.done", ...summary });
    return { ok: true, body: summary };
  });
}
