import { NextResponse } from "next/server";
import { crc32, deflateSync } from "node:zlib";
import { buildReceiptPdf, type ReceiptData } from "@/lib/pdf/receipt";

/** A drawn 128 px sample logo (RGBA PNG made here in code, no image file in git): an indigo ring on transparency. */
function sampleLogo(): Uint8Array {
  const n = 128, raw = Buffer.alloc((n * 4 + 1) * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const d = Math.hypot(x - 63.5, y - 63.5), o = y * (n * 4 + 1) + 1 + x * 4;
    const on = d < 60 && (d > 44 || (Math.abs(x - 63.5) < 9 || Math.abs(y - 63.5) < 9) && d < 36);
    if (on) { raw[o] = 67; raw[o + 1] = 56; raw[o + 2] = 202; raw[o + 3] = 255; }
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(n, 0); ihdr.writeUInt32BE(n, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

export const runtime = "nodejs";

// Dev-only sample receipt (not compiled in production: `*.dev.ts`). A fictional institution (SMP-000) and invented
// amounts; nothing is read from or written to any database. ?void=1 shows the VOID copy, ?many=1 a long list, ?grad=1 a student who was graduated when paying,
// ?logo=1 the institution logo (media PR).
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const voided = q.get("void") === "1";
  const many = q.get("many") === "1";
  const grad = q.get("grad") === "1";   // 5.3b: paid while graduated
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const d: ReceiptData = {
    institution: { name: "Sample Business Management College", address: "Station Road, Valuka, Mymensingh (2nd floor)", phone: "01700-000000", eiin: "000000" },
    receiptNo: "SMP-000-2026-000123", dateText: "16 Dec 2026, 10:30",
    student: { name: "নুসরাত জাহান ক্ষমা", code: "2026-0012", className: "11 (HSC BMT)", section: "A", roll: "12", status: grad ? "Graduated student" : null },
    lines: many
      ? months.map((m) => ({ label: "Monthly Tuition Fee", period: `${m} 2026`, amount: "1500.00", part: false }))
      : [{ label: "Monthly Tuition Fee", period: "Oct 2026", amount: "800.00", part: false },
         { label: "Monthly Tuition Fee", period: "Nov 2026", amount: "1500.00", part: false },
         { label: "Form Fill-up Fee", period: "Nov 2026", amount: "2000.00", part: true }],
    total: many ? "18000.00" : "4300.00", method: "bKash", reference: "TRX-88231947",
    previousDues: many ? "18000.00" : "7300.00", currentDues: many ? "0.00" : "3000.00",
    note: "অক্টোবর ও নভেম্বরের বেতন", receivedBy: "Kamal Hossain", printedAt: "16 Dec 2026, 10:31",
    voided, voidReason: voided ? "ভুল শিক্ষার্থীর নামে আদায় (wrong student)" : null,
    logo: q.get("logo") === "1" ? sampleLogo() : null,
  };
  const t0 = performance.now();
  const pdf = await buildReceiptPdf(d);
  return new NextResponse(Buffer.from(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": "inline; filename=\"sample-receipt.pdf\"",
      "Cache-Control": "no-store", "X-Build-Ms": (performance.now() - t0).toFixed(1) },
  });
}
