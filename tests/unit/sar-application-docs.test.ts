import { beforeEach, describe, expect, it, vi } from "vitest";

const upload = vi.hoisted(() => vi.fn());
vi.mock("@/lib/blob/upload", () => {
  class ProofDocError extends Error {}
  return { ProofDocError, uploadProofDoc: upload };
});

import { ProofDocError } from "@/lib/blob/upload";
import { ApplicationDocError, checkApplicationDocs, uploadApplicationDocs } from "@/lib/sar/application-docs";

const MB = 1024 * 1024;
const pdf = (bytes: number, name = "doc.pdf") => new File([new Uint8Array(bytes)], name, { type: "application/pdf" });
const form = (files: Record<string, File | string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(files)) f.set(k, v);
  return f;
};

beforeEach(() => {
  upload.mockReset();
  upload.mockImplementation((file: File) => Promise.resolve({ url: `https://blob.example/${file.name}` }));
});

describe("checkApplicationDocs", () => {
  it("names each missing required document in its own field", () => {
    expect(checkApplicationDocs(form({}), { proofDoc: true, authorityDoc: true })).toEqual({
      ok: false,
      fieldErrors: {
        proofDoc: ["Attach your proof-of-status document."],
        authorityDoc: ["Attach your proof-of-authority document."],
      },
    });
  });

  it("treats an empty file input as none chosen, which is fine when optional", () => {
    const r = checkApplicationDocs(form({ proofDoc: pdf(10), authorityDoc: new File([], "") }), { proofDoc: true, authorityDoc: false });
    expect(r.ok && r.docs.authorityDoc).toBeNull();
  });

  it("refuses a bad file type in its own field", () => {
    const heic = new File([new Uint8Array(5)], "x.heic", { type: "image/heic" });
    expect(checkApplicationDocs(form({ proofDoc: pdf(5), authorityDoc: heic }), { proofDoc: true, authorityDoc: false })).toEqual({
      ok: false,
      fieldErrors: { authorityDoc: ["Document must be a PDF, PNG, or JPG."] },
    });
  });

  it("shares 4 MB between the two: each fits, together they must too", () => {
    expect(checkApplicationDocs(form({ proofDoc: pdf(2 * MB), authorityDoc: pdf(2 * MB) }), { proofDoc: true, authorityDoc: true }).ok).toBe(true);
    const over = checkApplicationDocs(form({ proofDoc: pdf(3 * MB), authorityDoc: pdf(1.5 * MB) }), { proofDoc: true, authorityDoc: true });
    expect(over).toMatchObject({ ok: false, fieldErrors: { proofDoc: [expect.stringMatching(/4\.5 MB/)], authorityDoc: [expect.stringMatching(/4\.5 MB/)] } });
  });
});

describe("uploadApplicationDocs", () => {
  it("uploads only what was chosen", async () => {
    expect(await uploadApplicationDocs({ proofDoc: pdf(1, "p.pdf"), authorityDoc: null })).toEqual({ proofDocUrl: "https://blob.example/p.pdf" });
    expect(upload).toHaveBeenCalledOnce();
  });

  it("says which document a refused file was", async () => {
    upload.mockImplementation((file: File) =>
      file.name === "a.pdf" ? Promise.reject(new ProofDocError("Document must be a PDF, PNG, or JPG.")) : Promise.resolve({ url: "u" }),
    );
    const err = await uploadApplicationDocs({ proofDoc: pdf(1, "p.pdf"), authorityDoc: pdf(1, "a.pdf") }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApplicationDocError);
    expect(err).toMatchObject({ field: "authorityDoc", message: "Document must be a PDF, PNG, or JPG." });
  });

  it("passes any other failure through for the caller to log", async () => {
    upload.mockRejectedValue(new Error("No Vercel Blob credentials"));
    await expect(uploadApplicationDocs({ proofDoc: pdf(1), authorityDoc: null })).rejects.toThrow("No Vercel Blob credentials");
  });
});
