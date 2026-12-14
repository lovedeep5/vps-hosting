# Phase 2: ordering with fake payments

Status: **waiting for sign-off.** Nothing here is built.

## Goal
On the deployed site you can pick an app, pay on a test checkout, watch the instance get set up, and see billing
behave through trial, renewal, failure and cancellation. No money moves and no server is created.

## How fake payments work
One payments interface in the API, with a driver chosen by `PAYMENTS_DRIVER`:

| Driver | When | Checkout |
|---|---|---|
| `fake` | now | our own test page |
| `stripe` | later | Stripe Checkout |

Both drivers report the same events: `checkout.completed`, `invoice.paid`, `invoice.failed`, `subscription.ended`,
`card.updated`. The rest of the platform listens only to these events, so adding Stripe later means writing one
driver. Each event is stored once (no double processing) and handled through the outbox.

The fake driver is for testing only. Every screen that touches it says "Test payments: no money is taken", and the
test routes do not exist unless `PAYMENTS_DRIVER=fake`.

## Rules
- Only team admins can order, cancel or see billing. Members see the instances.
- **Billing period, chosen at checkout:** monthly, 3 months, 6 months or yearly. The whole period is paid up front.
- One subscription per instance. A period starts the day the trial ends (or the order day without a trial).
- The price is fixed at the moment of ordering and stays the same at renewal. New prices apply to new orders.
- Cancel: the server runs to the end of the trial or paid period, then stops. Data is kept 30 days. No refunds,
  also on long periods, and checkout says so.
- Failed payment: "past due" with a banner, 3 retries; after 7 days unpaid, instances are suspended (data kept).
  Paying resumes them.
- Changing size during a period (Phase 5): bigger is charged the difference for the time left; smaller applies at renewal.
- Instance names are unique across the whole platform, because each becomes `name.<our domain>`.

## Trials (set by admin)
| Setting | Options | Default |
|---|---|---|
| Trials, whole platform | on / off | on |
| Trial length | days | 7 |
| Per plan (size) | follow the platform / off / own number of days | follow |
| Billing periods that get a trial | any of the four | all |
| Trial servers per team at a time | number | 1 |

A card is required for a trial. Checkout always says what will be charged and on which date. Changing these
settings affects new orders only; running trials keep their end date.

## Prices (set by admin)
For each plan, admin sees **what the provider charges us**, the markup, the resulting price, and can type a price
of their own.

**Price for a period = provider cost per month x months x (1 + markup), rounded up to a whole dollar.**

| Period | Default markup |
|---|---|
| Monthly | 50% |
| 3 months | 43% |
| 6 months | 37% |
| Yearly | 30% |

- Markup can be changed for the whole platform, per plan, and per plan and period. The closest setting wins.
- A typed price replaces the calculated one for that plan and period. "Reset" goes back to the calculation.
- **Minimum markup: 30%**, itself a setting. A markup or typed price below it is refused.
- Every change is saved with who and when.

Example for Small, assuming the provider charges $12 a month:

| Period | Provider cost | Markup | Customer pays | Per month | Saves vs monthly |
|---|---|---|---|---|---|
| Monthly | $12 | 50% | $18 | $18.00 | |
| 3 months | $36 | 43% | $52 | $17.33 | 4% |
| 6 months | $72 | 37% | $99 | $16.50 | 8% |
| Yearly | $144 | 30% | $188 | $15.67 | 13% |

Provider costs are typed by admin in this phase (my figures are from memory, check them before launch). From Phase 3
they are read from the provider, and admin is warned when a cost changes or a plan drops below the minimum.

## Catalog
- Apps: Uptime Kuma, plus n8n marked "licence pending" (not orderable).
- Sizes: Small 1 vCPU / 2 GB, Medium 2 / 4 GB, Large 4 / 8 GB.
- Regions: Bangalore first, then others as needed.

## Screens
| Screen | Change |
|---|---|
| New instance | Same screen plus a **billing period** choice showing price per month and saving. The button starts checkout, or orders straight away if a card is on file. Members see why they cannot order |
| **Admin > Pricing** | Real data. Table per plan: provider cost, markup, calculated price, your price, margin, for all four periods. Trial settings above |
| **Test checkout** (new) | Order summary, choice of test card: works / declined now / works now but fails at renewal. Pay or cancel |
| Instance page | Live progress through the setup steps. Tabs that need a real server (logs, metrics, backups, env, domains) say "Available when real servers are connected" |
| Instances list, dashboard home | Show real orders |
| Billing | Real lines (with period and renewal date), invoices and card from the API. "Retry payment" and "Change card" use the test page |
| Billing, test controls (fake only) | "End trial now", "Renew now", "Fail next charge" so you can try a month in a minute |

Every screen handles loading, empty and error, in dark and light.

## Simulated provisioning (until Phase 3)
A `fake` server provider in the worker moves a paid order through `ordered > provisioning > deploying > running`
in about a minute, using the same job and step records the real provider will use. It can also be told to fail, to
check the error and retry path. The instance address is shown but does not open anything.

## API
| Route | What |
|---|---|
| `GET /apps`, `GET /order/options` | catalog, sizes, regions, trial days |
| `POST /instances` | admin. Returns `{ next: "checkout", url }` or `{ next: "done", instance }` |
| `GET /instances`, `GET /instances/:id`, `GET /jobs/:id` | the team's instances and progress |
| `POST /instances/:id/cancel`, `/resume` | admin |
| `GET /billing`, `/billing/summary`, `/billing/portal`; `POST /billing/retry` | admin, except the summary |
| `GET/PUT /admin/pricing`, `GET/PUT /admin/trials` | platform staff only |
| `GET/POST /test-pay/...` | fake driver only |

## Database
`apps`, `sizes` (with provider cost), `regions` (seeded), `prices` (markup and typed price per plan and period),
`trial_settings`, `price_history`, `customers` (one per team), `instances`, `jobs` (with steps),
`subscriptions`, `invoices`, `payment_events`.

## Build order (each one verified and pushed before the next)
1. **2.1** Catalog, plans and regions from the API, with admin pricing and trial settings.
2. **2.2** Order and test checkout; instance and subscription saved.
3. **2.3** Simulated provisioning and live order status.
4. **2.4** Trial end, renewal, failure, suspend, cancel.

## Done when
- On the deployed site: order Uptime Kuma, pay with a test card, and see it reach "running".
- A declined card creates no instance.
- Admin turns trials off (all, or one plan) and the order screen follows at once.
- Admin changes a markup or types a price, and new orders use it; running subscriptions keep theirs.
- A price below the minimum markup is refused.
- Each of the four periods charges the right total and renews on the right date.
- A second trial beyond the team's limit is charged immediately, and the order screen says so before you pay.
- "Fail next charge" leads to past due, then suspended, and paying brings the instance back.
- Cancel and resume behave as in the rules above.
- A member cannot order or open billing, and one team can never see another team's instances.
- Tests cover all of these, including the same payment event arriving twice.

## Not included
Stripe itself, real servers, the template system, email notifications, admin screens other than pricing, and tax
invoices (GST/VAT, open question 2 in PLAN.md).
