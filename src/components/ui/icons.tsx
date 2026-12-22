import {
  LayoutDashboard, Building2, Users, Wallet, Send, ArrowLeftRight, FileText, ShieldCheck, Settings, Landmark,
  Receipt, TrendingUp, TrendingDown, Clock, Check, Lock, GraduationCap, UserPlus, Moon, Sun, Monitor, Bell, Search,
  Menu, Ellipsis, ChevronDown, ChevronLeft, ChevronRight, X, CircleAlert, Info, CircleCheck, LogOut, Plus, Download,
  Inbox, User, TriangleAlert, RefreshCw, House, Banknote, HandCoins, ChartColumn, Ban, CircleX, Languages, KeyRound, Copy, Link2, Calendar, Funnel, ArrowRight, Undo2, Archive, ArchiveRestore, Layers, Pencil, Printer, Upload, Camera, ImagePlus, Trash2, Eye, EyeOff, type LucideProps,
} from "lucide-react";
import type { ComponentType } from "react";

const MAP = {
  dashboard: LayoutDashboard, building: Building2, users: Users, wallet: Wallet, send: Send, swap: ArrowLeftRight,
  report: FileText, shield: ShieldCheck, settings: Settings, bank: Landmark, receipt: Receipt, up: TrendingUp, down: TrendingDown,
  clock: Clock, check: Check, lock: Lock, student: GraduationCap, adduser: UserPlus, moon: Moon, sun: Sun, monitor: Monitor,
  bell: Bell, search: Search, menu: Menu, more: Ellipsis, chevdown: ChevronDown, chevleft: ChevronLeft, chevright: ChevronRight,
  x: X, alert: CircleAlert, info: Info, ok: CircleCheck, logout: LogOut, plus: Plus, download: Download, inbox: Inbox,
  eye: Eye, eyeoff: EyeOff, user: User, warn: TriangleAlert, retry: RefreshCw, home: House, cash: Banknote, collect: HandCoins, chart: ChartColumn, language: Languages,
  ban: Ban, fail: CircleX, key: KeyRound, copy: Copy, link: Link2, calendar: Calendar, filter: Funnel, arrowright: ArrowRight, undo: Undo2,
  archive: Archive, restore: ArchiveRestore, layers: Layers, edit: Pencil, print: Printer, upload: Upload, camera: Camera, image: ImagePlus, trash: Trash2,
} as const;
export type IconName = keyof typeof MAP;

/** Decorative by default (aria-hidden). Pass aria-label for a meaningful icon. */
export function Icon({ name, ...p }: { name: IconName } & LucideProps) {
  const C = MAP[name] as ComponentType<LucideProps>;
  return <C className="ic" strokeWidth={1.75} aria-hidden={p["aria-label"] ? undefined : true} {...p} />;
}
