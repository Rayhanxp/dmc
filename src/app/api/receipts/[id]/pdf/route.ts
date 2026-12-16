import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/auth";
import { buildReceiptPdf } from "@/lib/pdf/receipt";
import { toReceiptPdfData, type ReceiptRow } from "@/lib/receipts";

export const runtime = "nodejs";

// Fee receipt PDF (voucher Variant B, A4, Student + Office copy). One query: receipt_data (023) checks the payment
// belongs to the caller's institution, or that the caller is the Super Admin. ?download=1 saves instead of opening.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await getSessionProfile();
  if (!me) return new NextResponse("Unauthorized", { status: 401 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse("Not found", { status: 404 });

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("receipt_data", { p_id: id });
  if (error) { console.error("receipt_data failed:", error.code, error.message); return new NextResponse("Error", { status: 500 }); }
  if (!data) return new NextResponse("Not found", { status: 404 });
  const row = data as ReceiptRow;
  const pdf = await buildReceiptPdf(toReceiptPdfData(row));
  const download = new URL(req.url).searchParams.get("download") === "1";
  return new NextResponse(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${row.receipt_no}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
