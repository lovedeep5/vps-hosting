import type { SizeId, TierId } from "@vps/types";

// Display helpers. Anything relative to "now" takes `now` as an argument so render stays deterministic.

/** Plans, smallest first. */
export const SIZE_ORDER: SizeId[] = ["1gb", "2gb", "4gb", "8gb", "16gb"];
export const SIZE: Record<SizeId, string> = { "1gb": "1 GB", "2gb": "2 GB", "4gb": "4 GB", "8gb": "8 GB", "16gb": "16 GB" };
export const TIER: Record<TierId, string> = { standard: "Standard", premium: "Premium" };

const WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];

/** 3 -> "Three", 14 -> "14" */
export const countWord = (n: number) => WORDS[n] ?? String(n);

export const plural = (n: number, one: string, many = one + "s") => (n === 1 ? one : many);

export function money(minor: number, currency = "USD") {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: minor % 100 ? 2 : 0,
  }).format(minor / 100);
}

/** Date-only strings ("2027-01-01") are calendar dates: read them in local time, not as UTC midnight. */
function parseDate(iso: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(iso);
}

/** "1 Jan" */
export function shortDate(iso: string) {
  return parseDate(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

/** "8 Dec 2026" */
export function longDate(iso: string) {
  return parseDate(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** "Today 03:00", "Yesterday 03:00", "4 Dec 03:00" */
export function dayTime(iso: string, now: number) {
  const d = new Date(iso);
  const t = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(new Date(now)) - day(d)) / 86_400_000);
  if (diff === 0) return `Today ${t}`;
  if (diff === 1) return `Yesterday ${t}`;
  return `${shortDate(iso)} ${t}`;
}

/** dayTime for mid-sentence use: "today 03:00", "9 Dec 03:00" */
export const dayTimeInline = (iso: string, now: number) => dayTime(iso, now).replace(/^(Today|Yesterday)/, (m) => m.toLowerCase());

/** "12 min", "3 h", "2 days" */
export function duration(fromIso: string, now: number) {
  const m = Math.max(1, Math.round((now - new Date(fromIso).getTime()) / 60_000));
  if (m < 60) return `${m} min`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h`;
  return `${Math.round(h / 24)} days`;
}
