# Phase 2: catalog, ordering and fake payments

Status: catalog, prices and offers agreed 2026-12-15. **Steps 2.1 to 2.4 are built.** Unpaid, paused instances are kept until someone decides how long to keep them.

## Goal
On the deployed site you can pick an app, a tier, a plan and a location, use welcome credit or a coupon, pay on a
test checkout, watch the instance get set up, and see billing behave through renewal, failure and cancellation.
No money moves and no server is created.

## Catalog

### Tiers
| | Standard | Premium |
|---|---|---|
| For | testing, side projects | business use |
| Locations | US, Europe | US, Europe, Asia-Pacific and more |
| Availability | can sell out | normally in stock |
| Backups kept | 7 days | 30 days |
| Support reply | within 2 business days | same business day |

Customers never see which provider is behind a plan. Premium is not advertised as faster.

### Plans
Specs are the guaranteed minimum, the same in both tiers. A server that is bigger than the plan is given as it is.

| Plan | 1 GB | 2 GB | 4 GB | 8 GB | 16 GB |
|---|---|---|---|---|---|
| vCPU / disk | 1 / 25 GB | 1 / 40 GB | 1 / 40 GB | 2 / 80 GB | 4 / 160 GB |
| Tiers | both | both | both | both | Standard only for now |

Each app sets its smallest plan (Uptime Kuma 1 GB, n8n 2 GB); smaller plans are not offered for it.

### Prices (USD)
| Standard | 1 GB | 2 GB | 4 GB | 8 GB | 16 GB |
|---|---|---|---|---|---|
| Monthly | 9 | 12 | 15 | 29 | 55 |
| 3 months | 26 | 34 | 43 | 83 | 157 |
| 6 months | 49 | 65 | 81 | 157 | 297 |
| Yearly | 90 | 120 | 150 | 290 | 550 |

| Premium | 1 GB | 2 GB | 4 GB | 8 GB |
|---|---|---|---|---|
| Monthly | 12 | 19 | 36 | 69 |
| 3 months | 34 | 54 | 103 | 197 |
| 6 months | 65 | 103 | 194 | 373 |
| Yearly | 120 | 190 | 360 | 690 |

The rule behind them: 3 months is about 5% off, 6 months about 10% off, yearly is 2 months free.

### Server options (offers) behind each plan
| Offer, cost per month | 1 GB | 2 GB | 4 GB | 8 GB | 16 GB |
|---|---|---|---|---|---|
| Standard US: InterServer | $3 | $3 | $6 | $12 | $24 |
| Standard Europe | DigitalOcean $6 | Hetzner ~$7.60 | Hetzner ~$7.60 | Hetzner ~$11.10 | Hetzner ~$19.90 |
| Premium: DigitalOcean | $6 | $12 | $24 | $48 | not offered |

Costs are list prices read on 2026-12-14. Hetzner is its cost-optimized range at an assumed €1 = $1.17 plus €0.50
for an IPv4 address. AWS Lightsail can be added to Premium later.

## Rules

### Prices and profit
- A price is stored for each tier, plan and period. Admin sets it directly; a "suggest" button applies the rule above
  to the monthly price.
- Admin sees, next to each price and each offer: provider cost, markup and profit per month.
  Profit = price per month - server cost - payment fee - backup storage. The fee (assumed 5% + $0.30) and storage
  (assumed $0.30) are settings.
- There is no hard minimum markup. Admin gets a warning when a price leaves less than the plan's minimum profit.
- **Minimum profit per month** (setting per plan): Standard 1 GB $0.50, 2 GB $1, 4 GB and up $3;
  Premium 1 GB and 2 GB $2, 4 GB and up $3.
- A price is fixed at the moment of ordering and stays the same at renewal. New prices apply to new orders.
- Every price change is saved with who and when. A provider cost change never changes a customer price.

### Choosing the server and stock
- Each offer has: tier, plan, location, provider, region, server type, CPU architecture, cost, priority, enabled,
  in stock.
- We take the cheapest enabled offer in stock that meets the plan and leaves the minimum profit for the chosen period.
  The instance records the offer and cost used.
- A location with no usable offer for the chosen plan is not shown. A plan with none anywhere shows "Sold out"; it is not removed.
- Arm offers are used only for apps that publish Arm images.
- Stock is only an indication. If creating the server fails after payment, try the next usable offer in the same
  location. If none, ask the customer to take another location or be refunded. Credit and coupon uses are given back.

### Billing
- Only team admins can order, cancel or see billing. Members see the instances.
- Billing period chosen at checkout: monthly, 3 months, 6 months or yearly, paid up front. No free trial.
- One subscription per instance. The period starts on the order day.
- Cancel: the server runs to the end of the paid period, then stops. Data is kept 30 days. No refunds (except when
  we cannot deliver), also on long periods, and checkout says so.
- Failed payment: "past due" with a banner, 3 retries; after 7 days unpaid, instances are suspended (data kept).
  Paying resumes them.
- Changing size during a period (Phase 5): bigger is charged the difference for the time left; smaller applies at
  renewal. Changing tier means moving to a new server and is built after launch.
- Instance names are unique across the whole platform, because each becomes `name.<our domain>`.

### Welcome credit
- $5 for each new customer, expiring 3 days after signup, with a countdown in the console.
- It is money off the first order, on any tier or period, for plans of 2 GB and up. **The 1 GB plan gets no welcome
  credit** (it is our cheapest to run; the minimum plan size is an admin setting). The rest is paid by card.
- Credit that an admin gives to one customer works on any plan.
- Renewals are at full price.
- Once per person and once per card.
- Admin settings: on/off, amount, days. Admin can also give credit to a particular customer.
- It is used up only when a payment succeeds. A declined card, or a card already used for a welcome credit, leaves it
  untouched.

### Promo coupons
- Discount: percent or fixed amount.
- Applies to: first payment, a set number of payments, or every renewal.
- Limits: tiers, plans and periods; start and end dates; total uses; once per customer; new customers only; on/off.
- With welcome credit: not stacked by default, the customer gets whichever is bigger. A coupon can be set to allow
  stacking.
- A total is never below zero. Admin is warned when a coupon would sell a plan below its server cost.
- Admin sees uses and total discount given for each code.

## How fake payments work
One payments interface in the API, with a driver chosen by `PAYMENTS_DRIVER`:

| Driver | When | Checkout |
|---|---|---|
| `fake` | now | our own test page |
| `stripe` or another processor | later | the processor's checkout |

All drivers report the same events: `checkout.completed`, `invoice.paid`, `invoice.failed`, `subscription.ended`,
`card.updated`, with a card fingerprint. The rest of the platform listens only to these events. Each event is stored
once (no double processing) and handled through the outbox. Discounts are worked out by us and the driver is given
the amount to charge.

The fake driver is for testing only. Every screen that touches it says "Test payments: no money is taken", and the
test routes do not exist unless `PAYMENTS_DRIVER=fake`.

## Screens
| Screen | Change |
|---|---|
| New instance | Choose tier, plan, location, then billing period (price per month and saving shown). Coupon box, credit line and total. Sold-out states. Members see why they cannot order |
| Dashboard | Welcome credit banner with countdown |
| **Admin > Plans and pricing** | Real data: plans, prices per period, offers with cost, profit and stock, minimum profit, fee settings |
| **Admin > Coupons** (new) | List, create, edit, switch off, usage |
| **Admin > Credit** (new) | Welcome credit settings; give credit to a customer (also on the user's page) |
| **Test checkout** (new) | Order summary and test card: works / declined now / works now but fails at renewal. A card ID field to test "once per card" |
| Instance page | Live progress through the setup steps. Tabs that need a real server say "Available when real servers are connected" |
| Instances list, dashboard home | Show real orders |
| Billing | Real lines (period, renewal date, discounts), invoices and card from the API. "Retry payment" and "Change card" use the test page |
| Test controls (fake only) | "Renew now", "Fail next charge", "Expire credit", offer out of stock, fail server creation |
| Everywhere | Trial wording and settings from the mock screens are removed |

Every screen handles loading, empty and error, in dark and light.

## Simulated provisioning (until Phase 3)
A `fake` server provider in the worker moves a paid order through `ordered > provisioning > deploying > running` in
about a minute, using the same job and step records the real providers will use. The instance address is shown but
does not open anything.

## API
| Route | What |
|---|---|
| `GET /apps`, `GET /order/options` | catalog, tiers, plans, locations, prices, stock, credit |
| `POST /order/quote` | total for a choice, with coupon and credit |
| `POST /instances` | admin. Returns `{ next: "checkout", url }` or `{ next: "done", instance }` |
| `GET /instances`, `GET /instances/:id`, `GET /jobs/:id` | the team's instances and progress |
| `POST /instances/:id/cancel`, `/resume` | admin |
| `GET /billing`, `/billing/summary`, `/billing/portal`; `POST /billing/retry` | admin, except the summary |
| `/admin/plans`, `/admin/offers`, `/admin/pricing`, `/admin/coupons`, `/admin/credit` | platform staff only |
| `/test-pay/...` | fake driver only |

## Database
`apps` (with smallest plan), `plans`, `locations`, `offers`, `prices`, `price_history`, `coupons`,
`coupon_redemptions`, `credit_settings`, `credits`, `customers` (one per team), `instances`, `jobs` (with steps),
`subscriptions`, `invoices`, `payment_events`.

## Build order (each one verified and pushed before the next)
1. **2.1** Plans, locations, offers and prices from the API, with admin pricing and stock.
2. **2.2** Order and test checkout with welcome credit and coupons; instance and subscription saved.
3. **2.3** Simulated provisioning and live order status.
4. **2.4** Renewal, failure, suspend, cancel.

## Done when
- On the deployed site: order Uptime Kuma, pay with a test card, and see it reach "running".
- A declined card creates no instance and uses up no credit or coupon.
- Each tier, plan and period charges the price in the tables above and renews on the right date.
- Admin changes a price and new orders use it; running subscriptions keep theirs.
- Admin marks an offer out of stock: the next usable offer is chosen, or the location cannot be picked, or the plan
  shows "Sold out".
- A failed server creation tries the next offer, then asks for another location or refunds.
- Welcome credit comes off the first order only, expires after 3 days and cannot be used twice by one person or card.
- Each coupon limit is enforced, and stacking follows the rule.
- "Fail next charge" leads to past due, then suspended, and paying brings the instance back.
- Cancel and resume behave as in the rules above.
- A member cannot order or open billing, and one team can never see another team's instances.
- Tests cover all of these, including the same payment event arriving twice.

## Not included
A real payment processor, real servers, the template system, email notifications, other admin screens, and tax
(open question 2 in PLAN.md).

## To check before launch
- InterServer's API can create and delete servers (Standard US depends on it). Needs their API docs.
- How often Hetzner cost-optimized servers are in stock: log it for two weeks once we have a token. All showed
  unavailable on 2026-12-14.
- A second low-cost provider for Europe.
- Disk sizes on InterServer and DigitalOcean meet the plan minimums.
- Each app actually runs well on the smallest plan it allows, especially 1 GB.
