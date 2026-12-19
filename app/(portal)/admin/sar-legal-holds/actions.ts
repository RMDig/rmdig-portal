"use server";

import { and, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";

import { portalActor } from "@/lib/auth/portal-actor";
import { hasPlatformRole } from "@/lib/auth/roles";
import { db } from "@/lib/db";
import { isUniqueViolation } from "@/lib/db/errors";
import { sarLegalHolds, sarOrgs } from "@/lib/db/schema";
import { deleteReleasedHoldCopies, type ReleasedHoldCopies } from "@/lib/deletion/intake-copies";
import { logger } from "@/lib/logger";
import { LEGAL_HOLD_KIND_LABEL, releaseLegalHoldSchema, setLegalHoldSchema } from "@/lib/sar/legal-holds";

// Legal holds on SAR orgs (AvServ plan 81 D4). rmdig_admin only. A hold is a
// record: it's set with a reason and released with one, never edited or
// deleted (migration 0049's trigger holds the table to that). Releasing an
// erasure hold deletes, in the same transaction, the copies it kept for
// deletion requests (sar_erasure_held_copies).

export type LegalHoldResult =
  | { ok: true; message: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string[] | undefined> };

async function adminId(): Promise<string | null> {
  const actor = await portalActor();
  if (!actor.ok || !(await hasPlatformRole(actor.userId, "rmdig_admin"))) return null;
  return actor.userId;
}

export async function setLegalHoldAction(_prev: LegalHoldResult | null, formData: FormData): Promise<LegalHoldResult> {
  const actor = await adminId();
  if (!actor) return { ok: false, error: "Only a platform administrator can set a legal hold." };

  const parsed = setLegalHoldSchema.safeParse({
    orgId: formData.get("orgId") ?? "",
    kinds: formData.getAll("kinds"),
    reason: formData.get("reason") ?? "",
  });
  if (!parsed.success) {
    return { ok: false, error: "Please fix the highlighted fields.", fieldErrors: parsed.error.flatten().fieldErrors };
  }
  const { orgId, kinds, reason } = parsed.data;

  const [org] = await db.select({ name: sarOrgs.name, isDrill: sarOrgs.isDrill }).from(sarOrgs).where(eq(sarOrgs.id, orgId)).limit(1);
  if (!org || org.isDrill) return { ok: false, error: "Choose an organization.", fieldErrors: { orgId: ["Choose an organization."] } };

  try {
    await db.transaction(async (tx) => {
      for (const kind of kinds) await tx.insert(sarLegalHolds).values({ orgId, kind, reason, setByUserId: actor });
    });
  } catch (err) {
    if (isUniqueViolation(err)) {
      const msg = "This organization already has an open hold of that kind. Release it first, or set only the other kind.";
      return { ok: false, error: msg, fieldErrors: { kinds: [msg] } };
    }
    logger.error({ event: "sar.legal_hold.set_failed", actor, orgId, err });
    return { ok: false, error: "Couldn't set the hold. Try again." };
  }
  logger.info({ event: "sar.legal_hold.set", actor, orgId, kinds });
  revalidatePath("/admin/sar-legal-holds");
  return { ok: true, message: `Set on ${org.name}: ${kinds.map((k) => LEGAL_HOLD_KIND_LABEL[k]).join("; ")}.` };
}

export async function releaseLegalHoldAction(_prev: LegalHoldResult | null, formData: FormData): Promise<LegalHoldResult> {
  const actor = await adminId();
  if (!actor) return { ok: false, error: "Only a platform administrator can release a legal hold." };

  const parsed = releaseLegalHoldSchema.safeParse({
    holdId: formData.get("holdId") ?? "",
    releaseReason: formData.get("releaseReason") ?? "",
  });
  if (!parsed.success) {
    return { ok: false, error: "Please fix the highlighted fields.", fieldErrors: parsed.error.flatten().fieldErrors };
  }
  const { holdId, releaseReason } = parsed.data;

  let released: { orgId: string; kind: string; copies: ReleasedHoldCopies | null } | null;
  try {
    released = await db.transaction(async (tx) => {
      const now = new Date();
      const [hold] = await tx
        .update(sarLegalHolds)
        .set({ releasedAt: now, releasedByUserId: actor, releaseReason })
        .where(and(eq(sarLegalHolds.id, holdId), isNull(sarLegalHolds.releasedAt)))
        .returning({ orgId: sarLegalHolds.orgId, kind: sarLegalHolds.kind });
      if (!hold) return null;
      const copies = hold.kind === "erasure" ? await deleteReleasedHoldCopies(tx, hold.orgId, now) : null;
      return { ...hold, copies };
    });
  } catch (err) {
    logger.error({ event: "sar.legal_hold.release_failed", actor, holdId, err });
    return { ok: false, error: "Couldn't release the hold. Try again." };
  }
  if (!released) return { ok: false, error: "That hold was already released. Reload to see the current holds." };
  logger.info({ event: "sar.legal_hold.released", actor, holdId, orgId: released.orgId, kind: released.kind, ...(released.copies ?? {}) });
  revalidatePath("/admin/sar-legal-holds");
  return { ok: true, message: released.copies ? releasedCopiesMessage(released.copies) : "Released. Scheduled deletion resumes for what this hold kept." };
}

const n = (count: number, what: string) => `${count} ${what}${count === 1 ? "" : "s"}`;

function releasedCopiesMessage(c: ReleasedHoldCopies): string {
  if (c.requests === 0) return "Released. No deletion request's copies were kept under this hold.";
  return `Released. Deleted what this hold kept for ${n(c.requests, "deletion request")}: ${n(c.messagesDeleted, "intake message")}, ${n(c.acksDeleted, "ack")} and ${n(c.decisionsDeleted, "approval decision")}.`;
}
