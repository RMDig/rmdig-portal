import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";

import { auth } from "@/lib/auth";
import { isSarApprover } from "@/lib/auth/roles";
import { getProofDoc } from "@/lib/blob/upload";
import { db } from "@/lib/db";
import { sarOrgs } from "@/lib/db/schema";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The only way to open a SAR proof document: staff only, streamed from the
// private Blob store, never cached, and logged. The org row's blob URL never
// reaches the browser. `?doc=authority` opens the proof of authority (AvServ
// plan 81 D3); without it, the proof of organization.
const UUID = /^[0-9a-f-]{36}$/i;

export async function GET(req: Request, { params }: { params: Promise<{ orgId: string }> }) {
  const session = await auth();
  const staffId = session?.user?.id;
  if (!staffId || !(await isSarApprover(staffId))) {
    return new NextResponse("Not found", { status: 404 });
  }

  const { orgId } = await params;
  if (!UUID.test(orgId)) return new NextResponse("Not found", { status: 404 });
  const docParam = new URL(req.url).searchParams.get("doc");
  if (docParam !== null && docParam !== "authority") return new NextResponse("Not found", { status: 404 });
  const doc = docParam === "authority" ? "authority" : "organization";

  const [org] = await db
    .select({ url: doc === "authority" ? sarOrgs.authorityDocUrl : sarOrgs.proofDocUrl })
    .from(sarOrgs)
    .where(eq(sarOrgs.id, orgId))
    .limit(1);
  if (!org) return new NextResponse("Not found", { status: 404 });
  // Only a drill team has no proof of organization (sar_orgs_proof_unless_drill);
  // proof of authority is optional for some teams (sar_orgs_authority_when_required).
  if (org.url === null) {
    return new NextResponse(
      doc === "authority" ? "This organization has no proof-of-authority document." : "A drill team has no proof document.",
      { status: 404 },
    );
  }

  let file: Awaited<ReturnType<typeof getProofDoc>>;
  try {
    file = await getProofDoc(org.url);
  } catch (err) {
    logger.error({ event: "sar.proof.read_failed", staffId, orgId, doc, err });
    return new NextResponse("Couldn't load the document. Try again.", { status: 502 });
  }
  if (!file) {
    logger.warn({ event: "sar.proof.missing", staffId, orgId, doc });
    return new NextResponse("This document is no longer in storage.", { status: 404 });
  }

  logger.info({ event: "sar.proof.viewed", staffId, orgId, doc });
  return new NextResponse(file.stream, {
    headers: {
      "content-type": file.contentType,
      "content-disposition": "inline",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
