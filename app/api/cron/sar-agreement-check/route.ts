import { runCron } from "@/lib/cron/run";
import { logger } from "@/lib/logger";
import { runAgreementReacceptanceCheck } from "@/lib/sar/participation-agreement/reacceptance";

// Daily (vercel.json crons): pages staff for each team taking part that hasn't
// accepted the current Participation Agreement (AvServ plan 81 §4).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(req: Request) {
  return runCron(req, "sar_agreement_check", async () => {
    const summary = await runAgreementReacceptanceCheck();
    logger.info({ event: "cron.sar_agreement_check.done", ...summary });
    return { ok: true, body: summary };
  });
}
