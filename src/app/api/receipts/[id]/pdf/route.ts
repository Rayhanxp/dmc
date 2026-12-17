import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/auth";
import { buildReceiptPdf } from "@/lib/pdf/receipt";
import { toReceiptPdfData, type ReceiptRow } from "@/lib/receipts";
import { BUCKET } from "@/lib/media/paths";
import type { SupabaseClient } from "@supabase/supabase-js";

/** The 128 px PNG logo for the PDF, or null (no logo, or it could not be read: the receipt is printed without it). */
async function receiptLogo(sb: SupabaseClient, code: string): Promise<Uint8Array | null> {
  const { data, error } = await sb.from("institutions").select("logo_pdf_path").eq("code", code).maybeSingle<{ logo_pdf_path: string | null }>();
  if (error) { console.error("receipt logo lookup failed:", error.message); return null; }
  if (!data?.logo_pdf_path) return null;
  const file = await sb.storage.from(BUCKET).download(data.logo_pdf_path);
  if (file.error || !file.data) { console.error("receipt logo download failed:", file.error?.message); return null; }
  return new Uint8Array(await file.data.arrayBuffer());
}

export const runtime = "nodejs";

// Fee receipt PDF (voucher Variant B, A4, Student + Office copy). One query: receipt_data (023) checks the payment
// belongs to the caller's institution, or that the caller is the Super Admin. ?download=1 saves instead of opening.
// Logo (media PR): + 1 query for the institution's logo_pdf_path (by its immutable code) and, only when set, one
// Storage download of that small PNG with the caller's own session (bucket RLS decides). Never a student photo.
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
  const pdf = await buildReceiptPdf({ ...toReceiptPdfData(row), logo: await receiptLogo(supabase, row.institution.code) });
  const download = new URL(req.url).searchParams.get("download") === "1";
  return new NextResponse(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${row.receipt_no}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
