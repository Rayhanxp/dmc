import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { ReceiptRow } from "@/lib/receipts";
import { ReceiptView } from "@/components/collect/receipt-view";
import type { Locale } from "@/i18n/config";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return { title: `Kosh · ${(await getTranslations("collect.receipt"))("title")}` };
}

// Queries: layout (institution) + receipt_data (023: the payment, its lines, the student and the institution, with the
// institution check inside SQL) = 2. ?new=1 right after saving shows the "recorded" notice.
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ new?: string }> }) {
  await requireRole("institution_admin");
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const sp = await searchParams;
  const sb = await createClient();
  const [{ data, error }, locale] = await Promise.all([sb.rpc("receipt_data", { p_id: id }), getLocale()]);
  if (error) throw new Error(`receipt_data: ${error.message}`);
  if (!data) notFound();
  return <ReceiptView r={data as ReceiptRow} justSaved={sp.new === "1"} locale={locale as Locale} />;
}
