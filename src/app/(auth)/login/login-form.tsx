"use client";
import { useActionState } from "react";
import { login, type LoginState } from "@/actions/auth";

export function LoginForm({ notice }: { notice?: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(login, {});
  const msg = state.error ?? notice;
  return (
    <form action={action} className="space-y-4">
      <label className="block text-sm font-medium text-slate-700">ইমেইল
        <input name="email" type="email" required autoComplete="email"
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200" />
      </label>
      <label className="block text-sm font-medium text-slate-700">পাসওয়ার্ড
        <input name="password" type="password" required autoComplete="current-password"
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200" />
      </label>
      {msg && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{msg}</p>}
      <button disabled={pending}
        className="w-full rounded-lg bg-indigo-600 px-4 py-2.5 font-medium text-white hover:bg-indigo-700 disabled:opacity-60">
        {pending ? "প্রবেশ হচ্ছে…" : "লগইন"}
      </button>
    </form>
  );
}
