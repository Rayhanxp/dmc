import { NextResponse } from "next/server";
import { buildReceiptPdf } from "@/lib/pdf/receipt";

export const runtime = "nodejs";

// Dev-only sample receipt (not compiled in production: `*.dev.ts`). Invented student and amounts; nothing is read from
// or written to any database. ?void=1 shows the cancelled stamp. Used to check Bengali shaping in real PDF viewers.
export async function GET(req: Request) {
  const voided = new URL(req.url).searchParams.get("void") === "1";
  const t0 = performance.now();
  const pdf = await buildReceiptPdf({
    institution: { name: "Valuka Business Management College", nameBn: "ভালুকা বিজনেস ম্যানেজমেন্ট কলেজ",
      address: "Square Masterbari, Valuka, Mymensingh (Care Aid Hospital building, 2nd floor)", phone: "01700-000000", eiin: "136124" },
    reference: "TRX-88231947", receiptNo: "VBM-004-2026-000123", studentCode: "VBM-0042", studentName: "শিক্ষার্থী নমুনা ক্ষুদ্র স্ত্রী",
    paidAtText: "15 Dec 2026, 10:30", method: "bKash", note: "ম্যানেজমেন্ট বিভাগ · স্ট্রিম ক্ষ ন্ট জ্ঞ ন্ত্র র্ক কৌ",
    total: "৳ 3,500.00",
    lines: [
      { label: "মাসিক বেতন · 2026-12", amount: "৳ 2,500.00" },
      { label: "পরীক্ষা ফি (Exam fee) · 2026-12", amount: "৳ 1,000.00" },
    ],
    voided, voidReason: voided ? "ভুল শিক্ষার্থীর নামে আদায়" : null,
  });
  return new NextResponse(Buffer.from(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": "inline; filename=\"sample-receipt.pdf\"",
      "Cache-Control": "no-store", "X-Build-Ms": (performance.now() - t0).toFixed(1) },
  });
}
