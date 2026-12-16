// Billing page: payment method, per-instance lines, invoices, dunning state.
import type { SizeId } from "./instances.ts";

export interface PaymentMethod {
  brand: string; // "Visa"
  last4: string;
  expMonth: number;
  expYear: number;
}

export interface BillingLine {
  instanceId: string;
  name: string;
  appName: string;
  size: SizeId;
  /** minor units per month */
  price: number;
  /** ISO date of the next charge */
  renewsAt: string;
  /** billing period in months and what one period costs (after any discount), minor units */
  months?: number;
  periodPrice?: number;
  /** set when cancelled: no further charges; the server stops on this date */
  cancelAt?: string;
}

export interface Invoice {
  id: string;
  number: string; // "INV-0042"
  /** ISO date */
  issuedAt: string;
  /** minor units */
  amount: number;
  status: "paid" | "open" | "failed" | "refunded";
  /** link to the PDF (hosted by the payment provider) */
  pdfUrl?: string;
  /** what the charge was for, e.g. "my-site, 3 months" */
  description?: string;
  /** discount and credit taken off, minor units */
  discount?: number;
}

/** "past_due": a charge failed and we are retrying; "suspended": retries ran out, instances are paused (data kept). */
export type BillingState = "ok" | "past_due" | "suspended";

export interface BillingDetails {
  state: BillingState;
  /** present unless state is "ok" */
  pastDue?: { invoiceId: string; number: string; amount: number; failedAt: string; reason: string; /** ISO; instances pause on this date when still unpaid */ suspendAt: string };
  currency: string;
  paymentMethod: PaymentMethod | null;
  lines: BillingLine[];
  invoices: Invoice[];
  /** payments are the test checkout: no money moves, and the test controls exist */
  testPayments?: boolean;
}
