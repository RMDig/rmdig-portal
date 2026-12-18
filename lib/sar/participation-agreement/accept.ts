import { desc, eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "../../db";
import { sarAgreementAcceptances, sarOrgs } from "../../db/schema";
import { logger } from "../../logger";
import { composeAgreement, scheduleARows } from "./compose";
import { currentParticipationAgreement, scheduleAFacts, sha256Hex } from "./index";

// Recording a team's acceptance of the Participation Agreement (AvServ plan 81
// §4). The caller has checked that the signer is an admin of the team and
// signed in recently. The text is composed again here from the version and the
// team's details as they stand now: the acceptance is refused unless it hashes
// to what the signer's page showed, so the record is of exactly that text.

const name = (what: string) => z.string().trim().min(1, `Enter your ${what}.`).max(200, `Your ${what} is too long (200 characters at most).`);

export const acceptAgreementSchema = z.object({
  version: z.coerce.number().int().min(1),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  signerName: name("full name"),
  signerTitle: name("title or role in the team"),
  confirm: z.literal("on", { message: "Tick the box to confirm." }),
});
export type AcceptAgreementInput = z.infer<typeof acceptAgreementSchema>;

/** Teams that can accept: under review, or live. A rejected or withdrawn team
 *  has nothing to accept. */
const ACCEPTING = new Set(["pending", "approved", "suspended", "leaving"]);

export type AcceptAgreementResult =
  | { ok: true; version: number; already: boolean }
  | { ok: false; code: "none_published" | "not_accepting" | "changed" | "write_failed"; error: string };

export async function acceptParticipationAgreement(orgId: string, userId: string, input: AcceptAgreementInput): Promise<AcceptAgreementResult> {
  const agreement = currentParticipationAgreement();
  if (!agreement) return { ok: false, code: "none_published", error: "No Participation Agreement is published yet, so there's nothing to accept." };

  const [org] = await db.select({ status: sarOrgs.status }).from(sarOrgs).where(eq(sarOrgs.id, orgId)).limit(1);
  if (!org || !ACCEPTING.has(org.status)) {
    return { ok: false, code: "not_accepting", error: "Your team isn't under review or taking part, so there's nothing to accept." };
  }
  const facts = await scheduleAFacts(orgId);
  if (!facts) return { ok: false, code: "not_accepting", error: "Your team isn't under review or taking part, so there's nothing to accept." };
  const schedule = scheduleARows(facts);
  const shown = composeAgreement(agreement, facts.name, schedule);
  const sha256 = sha256Hex(shown.text);
  if (input.version !== agreement.version || input.sha256 !== sha256) {
    logger.warn({ event: "sar.agreement.changed_since_shown", orgId, userId, shownVersion: input.version, currentVersion: agreement.version });
    return {
      ok: false,
      code: "changed",
      error: "The Agreement or your team's details changed after you opened this page. Read the updated text below, then accept again.",
    };
  }

  // A second submit of the same text records nothing new.
  const [latest] = await db
    .select({ version: sarAgreementAcceptances.agreementVersion, sha256: sarAgreementAcceptances.textSha256 })
    .from(sarAgreementAcceptances)
    .where(eq(sarAgreementAcceptances.orgId, orgId))
    .orderBy(desc(sarAgreementAcceptances.acceptedAt))
    .limit(1);
  if (latest && latest.version === agreement.version && latest.sha256 === sha256) return { ok: true, version: agreement.version, already: true };

  try {
    await db.insert(sarAgreementAcceptances).values({
      orgId,
      userId,
      signerName: input.signerName,
      signerTitle: input.signerTitle,
      agreementVersion: agreement.version,
      scheduleA: schedule,
      textSha256: sha256,
    });
  } catch (err) {
    logger.error({ event: "sar.agreement.accept_failed", orgId, userId, err });
    return { ok: false, code: "write_failed", error: "Couldn't record your acceptance. Try again in a moment." };
  }
  logger.info({ event: "sar.agreement.accepted", orgId, userId, version: agreement.version });
  return { ok: true, version: agreement.version, already: false };
}
