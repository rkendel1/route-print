# Staging: real Stripe test payments and a deployed server

**Status (2026-12-15): not run.**
- This build environment has no Stripe key and no Fly.io credentials.
- What *was* verified here:
  - `npx feltkit deploy --target fly` builds the deployment and boots it, and it answers its health and capability
    checks.
  - The production build (`feltkit build` then `feltkit start`) serves real Overture map data over HTTP
    (`POST /api/action/geo:features`).
- Place search on that local production server could not be checked. Its `ctx.fetch` resolves DNS itself, and
  `nominatim.openstreetmap.org` does not resolve in this sandbox. The evidence script reaches Nominatim live through
  the proxy.

Nothing below enables live payments or live fulfilment. Live mode needs separate, explicit authorisation.

## 1. What you provide

| What | Where it goes | Notes |
|---|---|---|
| Stripe **test** secret key `sk_test_…` (or a restricted `rk_test_…` with Checkout Sessions write, Refunds write, PaymentIntents read) | Fly secret `STRIPE_SECRET_KEY` | The server refuses a live key while Prodigi is in sandbox, and the reverse. |
| Prodigi **sandbox** key | Fly secret `PRODIGI_API_KEY` | The same key that produced `docs/evidence/prodigi-sandbox.json`. |
| S3-compatible bucket (e.g. Cloudflare R2), **https** endpoint, with a 30-day lifecycle rule on `orders/` | `PRINT_STORAGE_ENDPOINT`, `PRINT_STORAGE_BUCKET`, `PRINT_STORAGE_REGION`, `PRINT_STORAGE_ACCESS_KEY_ID`, `PRINT_STORAGE_SECRET_ACCESS_KEY` | Plain-http endpoints are refused. |
| A random secret of 32 characters or more | `PRINT_ORDER_SECRET` | `openssl rand -base64 48` |
| The staging URL | `PRINT_RETURN_URL=https://<app>.fly.dev/` | Must be https. |
| Fly.io account | `flyctl auth login` | |

## 2. Deploy

```bash
npx feltkit deploy --target fly
```
```bash
npx feltkit fly deploy
```
**Before the first deploy, raise the machine memory** in `.feltkit/deploy/fly.toml`. Set `[[vm]] memory = "2048mb"`
instead of the generated `512mb`. Rendering an 18 × 24 in print at 300 ppi peaked at 1.16 GB RSS in the evidence run
(`docs/evidence/real-data.json`, `prints[].peakRssMB`). That figure is the whole evidence process, so the server's own
peak still needs measuring on staging: render one 18 × 24 order and watch `fly logs` and the metrics. 512 MB would be
killed mid-render.

Then set the secrets (`fly secrets set …`, or let `feltkit fly deploy` prompt). Check:
```bash
curl -s https://<app>.fly.dev/_feltkit/health
```
```bash
curl -s -X POST https://<app>.fly.dev/api/action/geo:search -H 'content-type: application/json' -d '{"args":{"q":"Le Marais, Paris"}}'
```

## 3. Payment tests (Stripe test mode)

Use the app (or the web build) against the staging server. Each check names the evidence to keep.

1. **Checkout**
   - Make a Le Marais poster, choose Poster 18 × 24 in, ship to the US, and press Pay.
   - Expect a Stripe-hosted page in test mode for the shown total.
   - Evidence: the order's events (`orders:events`, admin), which hold `print file 5400×7200 …; vendor $…; customer $…`.
2. **Payment confirmation**
   - Pay with card `4242 4242 4242 4242`, any future date, any CVC, and a US address.
   - In the app, Orders → Refresh.
   - Expect "Order placed". The events show `Stripe session cs_test_… paid`, `sending to the vendor`, then
     `vendor created the order`, with a Prodigi sandbox order id `ord_…`.
3. **Order only after payment**
   - Start a second order and close the Stripe page without paying. Refresh.
   - Expect "Waiting for payment" and no Prodigi order. Search the sandbox dashboard by merchant reference to confirm.
4. **No duplicates**
   - Press Pay twice quickly on a new order: both presses must open the same Stripe session.
   - After paying, refresh from two devices at once.
   - Expect exactly one Prodigi order for that merchant reference. This is the order id, which is also the
     idempotency key.
5. **Refund**
   - Cancel the paid order from (2) while Prodigi still allows it (the sandbox allows this soon after creation).
   - Expect "Cancelled, refund on its way", one Stripe refund on the payment intent (in the Stripe dashboard), and
     the Prodigi order cancelled.
   - Refresh again and confirm no second refund.
6. **Reconciliation**
   - As an admin, call `orders:reconcile` (or wait for the scheduled job once one is configured).
   - Expect every open order brought up to date from Stripe and Prodigi, with no new vendor orders.
   - Whether Prodigi sandbox orders progress to shipped on their own is not verified; "shipped" with tracking is shown by the
     simulator tests (`tests/orders.test.ts`).
7. **Declined card**
   - Pay with `4000 0000 0000 0002`. Expect Stripe to refuse and the order to stay "Waiting for payment".

Record each order id, session id, refund id and Prodigi order id in `docs/evidence/staging.md`. Mark it **test mode**:
no money moved and nothing was printed.

## 4. Before live

Live payments and live fulfilment need explicit authorisation. They also need:
- a Prodigi live account;
- a Stripe live key;
- `STRIPE_AUTOMATIC_TAX=1` or a sales-tax decision;
- the privacy policy;
- a scheduled reconcile;
- per-customer quotas;
- the Overture attribution line (`docs/licensing.md`).
