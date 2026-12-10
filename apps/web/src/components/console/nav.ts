import { Boxes, CreditCard, LayoutGrid, Server, Settings, type LucideIcon } from "lucide-react";

export const BASE = "/dashboard";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  match: (path: string) => boolean;
}

export const NAV: { section: string; items: NavItem[] }[] = [
  {
    section: "Console",
    items: [
      { href: BASE, label: "Overview", icon: LayoutGrid, match: (p) => p === BASE },
      { href: `${BASE}/instances`, label: "Instances", icon: Server, match: (p) => p.startsWith(`${BASE}/instances`) },
      { href: `${BASE}/apps`, label: "Apps", icon: Boxes, match: (p) => p.startsWith(`${BASE}/apps`) || p.startsWith(`${BASE}/new`) },
      { href: `${BASE}/billing`, label: "Billing", icon: CreditCard, match: (p) => p.startsWith(`${BASE}/billing`) },
    ],
  },
  {
    section: "Account",
    items: [{ href: `${BASE}/settings`, label: "Settings", icon: Settings, match: (p) => p.startsWith(`${BASE}/settings`) }],
  },
];

/** Title for the top bar, from the current path. */
export function titleFor(path: string | null): string {
  if (!path) return "";
  for (const g of NAV) for (const i of g.items) if (i.match(path)) return i.label;
  return "Console";
}
