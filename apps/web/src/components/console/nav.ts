import {
  Archive,
  ArrowLeftRight,
  BarChart3,
  Boxes,
  CreditCard,
  Gift,
  Globe2,
  LayoutGrid,
  ScrollText,
  ListChecks,
  Server,
  Settings,
  Shield,
  Tags,
  Ticket,
  Users,
  type LucideIcon,
} from "lucide-react";

export const BASE = "/dashboard";
export const ADMIN = "/admin";

export type Area = "console" | "admin";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  match: (path: string) => boolean;
  /** live count next to the label */
  badge?: "instances" | "failedJobs";
  /** only shown to staff */
  adminOnly?: boolean;
  /** hidden from team members (admins of the active team only) */
  teamAdminOnly?: boolean;
}

export interface AreaConfig {
  home: string;
  /** shown after the logo */
  tag?: string;
  cta?: { href: string; label: string };
  nav: { section: string; items: NavItem[] }[];
}

const under = (base: string) => (p: string) => p.startsWith(base);

export const AREAS: Record<Area, AreaConfig> = {
  console: {
    home: BASE,
    cta: { href: `${BASE}/apps`, label: "New instance" },
    nav: [
      {
        section: "Console",
        items: [
          { href: BASE, label: "Overview", icon: LayoutGrid, match: (p) => p === BASE },
          { href: `${BASE}/instances`, label: "Instances", icon: Server, match: under(`${BASE}/instances`), badge: "instances" },
          { href: `${BASE}/apps`, label: "Apps", icon: Boxes, match: (p) => p.startsWith(`${BASE}/apps`) || p.startsWith(`${BASE}/new`) || (p.startsWith(`${BASE}/checkout`) && p !== `${BASE}/checkout/card`) },
          { href: `${BASE}/billing`, label: "Billing", icon: CreditCard, match: (p) => p.startsWith(`${BASE}/billing`) || p === `${BASE}/checkout/card`, teamAdminOnly: true },
        ],
      },
      {
        section: "Account",
        items: [
          { href: `${BASE}/team`, label: "Team", icon: Users, match: under(`${BASE}/team`) },
          { href: `${BASE}/settings`, label: "Settings", icon: Settings, match: under(`${BASE}/settings`) },
          { href: ADMIN, label: "Admin", icon: Shield, match: () => false, adminOnly: true },
        ],
      },
    ],
  },
  admin: {
    home: ADMIN,
    tag: "Admin",
    nav: [
      {
        section: "Platform",
        items: [
          { href: ADMIN, label: "Overview", icon: BarChart3, match: (p) => p === ADMIN },
          { href: `${ADMIN}/users`, label: "Users", icon: Users, match: under(`${ADMIN}/users`) },
          { href: `${ADMIN}/instances`, label: "Instances", icon: Server, match: under(`${ADMIN}/instances`) },
          { href: `${ADMIN}/jobs`, label: "Jobs", icon: ListChecks, match: under(`${ADMIN}/jobs`), badge: "failedJobs" },
        ],
      },
      {
        section: "Configure",
        items: [
          { href: `${ADMIN}/catalog`, label: "Catalog", icon: Boxes, match: under(`${ADMIN}/catalog`) },
          { href: `${ADMIN}/pricing`, label: "Pricing", icon: Tags, match: under(`${ADMIN}/pricing`) },
          { href: `${ADMIN}/coupons`, label: "Coupons", icon: Ticket, match: under(`${ADMIN}/coupons`) },
          { href: `${ADMIN}/credit`, label: "Credit", icon: Gift, match: under(`${ADMIN}/credit`) },
          { href: `${ADMIN}/backups`, label: "Backups", icon: Archive, match: under(`${ADMIN}/backups`) },
          { href: `${ADMIN}/providers`, label: "Providers", icon: Globe2, match: under(`${ADMIN}/providers`) },
          { href: `${ADMIN}/audit`, label: "Audit log", icon: ScrollText, match: under(`${ADMIN}/audit`) },
        ],
      },
      {
        section: "Switch",
        items: [{ href: BASE, label: "Customer console", icon: ArrowLeftRight, match: () => false }],
      },
    ],
  },
};

/** Title for the top bar, from the current path. */
export function titleFor(area: Area, path: string | null): string {
  if (!path) return "";
  for (const g of AREAS[area].nav) for (const i of g.items) if (i.match(path)) return i.label;
  return area === "admin" ? "Admin" : "Console";
}
