"use client";
import {
  LayoutDashboard, Building2, Users, Wallet, Send, ArrowLeftRight, FileText, ShieldCheck, Settings, Landmark,
  Receipt, TrendingUp, TrendingDown, Clock, Check, Lock, GraduationCap, UserPlus, type LucideProps,
} from "lucide-react";
import type { ComponentType } from "react";

const MAP = { dashboard: LayoutDashboard, building: Building2, users: Users, wallet: Wallet, send: Send, swap: ArrowLeftRight,
  report: FileText, shield: ShieldCheck, settings: Settings, bank: Landmark, receipt: Receipt, up: TrendingUp, down: TrendingDown,
  clock: Clock, check: Check, lock: Lock, student: GraduationCap, adduser: UserPlus } as const;
export type IconName = keyof typeof MAP;

export function Icon({ name, ...p }: { name: IconName } & LucideProps) {
  const C = MAP[name] as ComponentType<LucideProps>;
  return <C className="ic" strokeWidth={1.75} {...p} />;
}
