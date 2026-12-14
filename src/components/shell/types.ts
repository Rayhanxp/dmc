import type { IconName } from "@/components/ui/icons";

/** Plain data (serialisable): passed from server layouts to client nav pieces. */
export type NavItem = { href: string; label: string; icon: IconName; ready?: boolean; badge?: number };
export type NavGroup = { label?: string; items: NavItem[] };

export const isActive = (path: string, href: string) => path === href || path.startsWith(href + "/");
