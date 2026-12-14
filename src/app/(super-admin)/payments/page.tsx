import { getLocale } from "next-intl/server";
import { formatDateTime } from "@/i18n/format";
import { createClient } from "@/lib/supabase/server";
import { formatBDT, formatBDTFixed } from "@/lib/money";
import { Chip } from "@/components/ui/kpi";
import { ReviewActions } from "./review-actions";

type Row = { id: string; amount: number; note: string | null; status: string; submitted_at: string; review_note: string | null; institutions: { name: string; code: string } };

export default async function Payments() {
  const supabase = await createClient();
  const { data } = await supabase.from("remittance_submissions")
    .select("id, amount, note, status, submitted_at, review_note, institutions(name, code)").order("submitted_at", { ascending: false }).limit(200);
  const rows = (data ?? []) as unknown as Row[];
  const pending = rows.filter((r) => r.status === "pending");
  const done = rows.filter((r) => r.status !== "pending");
  const locale = await getLocale();
  return (
    <>
      <div><h1 className="h1">Payment Submissions</h1><div className="sub">প্রতিষ্ঠানের remittance আবেদন রিভিউ করুন</div></div>
      <section className="cd">
        <div className="hd" style={{ paddingBottom: 12 }}><span className="ch1">অপেক্ষমাণ</span><Chip tone={pending.length ? "wn" : "nt"}>{pending.length}</Chip></div>
        {pending.length === 0 ? <p className="empty">কোনো অপেক্ষমাণ আবেদন নেই</p> : pending.map((r) => (
          <div key={r.id} style={{ padding: "14px 18px", borderTop: "1px solid var(--bd)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
              <span className="nm"><span className="av">{r.institutions.name.split(/\s+/).slice(0, 2).map((w) => w[0]).join("")}</span><span><b>{r.institutions.name}</b><small>{r.institutions.code} · {formatDateTime(r.submitted_at, locale)}{r.note ? ` · ${r.note}` : ""}</small></span></span>
              <span style={{ fontSize: 20, fontWeight: 600 }}>{formatBDT(r.amount)}</span>
            </div>
            <ReviewActions id={r.id} />
          </div>
        ))}
      </section>
      <section className="cd">
        <div className="hd" style={{ paddingBottom: 12 }}><span className="ch1">ইতিহাস</span></div>
        <div className="tw"><table className="t">
          <thead><tr><th>প্রতিষ্ঠান</th><th>তারিখ</th><th>নোট</th><th className="r">পরিমাণ</th><th>অবস্থা</th></tr></thead>
          <tbody>
            {done.map((r) => (
              <tr key={r.id}><td>{r.institutions.name}</td><td>{formatDateTime(r.submitted_at, locale)}</td><td>{r.review_note ?? "—"}</td><td className="r">{formatBDTFixed(r.amount)}</td>
                <td><Chip tone={r.status === "approved" ? "ok" : "er"}>{r.status === "approved" ? "Approved" : "Rejected"}</Chip></td></tr>
            ))}
            {!done.length && <tr><td colSpan={5} className="empty">এখনো কিছু নেই</td></tr>}
          </tbody>
        </table></div>
      </section>
    </>
  );
}
