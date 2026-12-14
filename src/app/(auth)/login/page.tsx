import { LoginForm } from "./login-form";

const NOTICES: Record<string, string> = {
  not_configured: "Supabase কনফিগার করা নেই। .env.example থেকে .env.local বানিয়ে মান বসান।",
  inactive: "আপনার অ্যাকাউন্ট নিষ্ক্রিয় করা হয়েছে। Super Admin-এর সাথে যোগাযোগ করুন।",
  no_institution: "আপনার অ্যাকাউন্টে কোনো সক্রিয় প্রতিষ্ঠান যুক্ত নেই। Super Admin-এর সাথে যোগাযোগ করুন।",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <main className="grid min-h-screen place-items-center bg-slate-50 px-4">
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="mb-6">
          <div className="mb-3 grid h-10 w-10 place-items-center rounded-xl bg-indigo-600 font-bold text-white">K</div>
          <h1 className="text-xl font-semibold text-slate-900">Kosh-এ লগইন</h1>
          <p className="text-sm text-slate-500">আপনার প্রতিষ্ঠানের আর্থিক ব্যবস্থাপনা</p>
        </div>
        <LoginForm notice={error ? NOTICES[error] : undefined} />
      </div>
    </main>
  );
}
