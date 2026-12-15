# Physical commerce foundation and RoutePrint: evidence report

Date: 2026-12-15. Branch `claude/trusting-hopper-u181m2` in feltkit, appport-services, color-by-number and route-print.

Status words used here:

| Status | Meaning |
|---|---|
| **implemented** | The code exists. |
| **tested** | Automated tests pass. |
| **vendor-verified** | Run against the real Prodigi sandbox. |
| **staging-verified** | Run on a deployed staging server with real test-mode payments. |
| **production-verified** | Run live. |

Nothing here is staging-verified or production-verified.

## 1. Architecture decision

[feltkit/docs/ADR-0001](https://github.com/rkendel1/feltkit/blob/claude/trusting-hopper-u181m2/docs/ADR-0001-physical-commerce-ownership.md).
In short:
- **Placement does not change.**
  - `@feltdb/commerce` stays in FeltKit's repository, as the vendor-neutral capability plus its FeltKit-facing order
    service.
  - `@appport/prodigi` stays in appport-services, as the provider.
  - Orders stay in each application's own FeltDB, isolated by construction.
  - The AppBoundry runtime holds no print logic.
  - The evidence: two apps run the same code with no provider code of their own.
- **The application-identity gap.** The proposal is `ctx.integrations.invoke(cap, input, { as: "application" })`
  together with a provider flag `invocation: "application"`.
  - The provider would be kept off every published surface and run as `systemPrincipal("app:<id>")`.
  - It keeps FeltKit's credential custody and the `_feltkit_provider_calls` record.
  - Until then, `localInvoker` is the interim.
- **A central hosted commerce service: not now.** Revisit at a third application or when a cross-app operations need
  appears.

## 2. Real RoutePrint artwork

**Map data:**
- **Source: restored.** Geometry comes from Overture Maps release 2026-11-18.0, OSM-derived and ODbL, read directly
  from public GeoParquet with range requests (`shared/mapdata/overture.ts`). This is now the server default.
- **Index.** `assets/overture/2026-11-18.0.json` covers 256 files and 30,272 row groups. It is bundled into the
  server build.
- **Reads.** The 18 reads in the evidence run touched 95 files and 286 row groups. The median read took 4.7 s cold
  and the slowest 6.8 s.
- **Caching.** A release never changes, so cached areas are reused forever.
- **Search.** Place search stays on Nominatim, which was verified live from this environment.

**Checks:** `npm run evidence` ([real-data.md](real-data.md), [real-data.json](real-data.json)) passed all of them:

| Check | Result |
|---|---|
| Places | 6 places at 2 extents each (Manhattan, Le Marais, San Francisco, Pienza, Venice, Boston) |
| Known streets | All 15 named streets present, at both extents |
| Extent corners | Equal to an independent Mercator computation (< 1e-9°) |
| San Francisco | Bay and land pixel probes correct |
| Failures | 0 |

**Print-ready files**, in `docs/samples/print/`. Each is laid out for a real product and rendered at that product's
exact Prodigi print area:

| Role | Artwork | Product (SKU) | Pixels | ppi | File | Render |
|---|---|---|---|---|---|---|
| City | San Francisco | Fine art 16 × 24 in (GLOBAL-FAP-16X24) | 4800 × 7200 | 300 | 4.6 MB | 5.2 s |
| Neighbourhood | Le Marais, Paris | Poster 18 × 24 in (GLOBAL-BLP-18X24) | 5400 × 7200 | 300 | 6.6 MB | 6.2 s |
| Running route | Central Park Loop, 9.77 km | Fine art 12 × 16 in (GLOBAL-FAP-12X16) | 3600 × 4800 | 300 | 2.6 MB | 2.6 s |
| Hiking route | Dipsea Trail, 10.08 km | Canvas 16 × 20 in, landscape (GLOBAL-CAN-16X20) | 6054 × 4854 | 303 | 1.9 MB | 3.9 s |

All four are rated "good" by the quality check. Their extents equal their compositions', and each is credited
"© OpenStreetMap contributors · openstreetmap.org/copyright" in the corner. Previews and 100% crops are in
`docs/samples/print/previews/`.

**Routes:**
- **Running loop.** Traced from the OSM ways named East, West and Center Drive.
- **Hiking route.** The OSM ways named "Dipsea Trail" (about 9.3 km), with 5 gaps between named sections (463, 145,
  102, 67 and 6 m) joined along the shortest mapped ways.
  - Those joins may differ from the race route.
  - The real Dipsea is about 11.9 km. The rest runs on streets and steps under other names in Mill Valley.
  - The GPX says all of this.
- **No times or elevations.** None are invented: the posters show distance only.

**Fidelity fixes found from the renders:**
- **Water.** Overture's named "bay" outlines overlapped the ocean and cancelled its fill. Now only real water bodies
  are drawn, one polygon at a time.
- **Underground canal.** The Canal Saint-Martin under Boulevard Richard-Lenoir (OSM level −2) was drawn. Underground
  water is now dropped.
- **Sidewalks.** Sidewalks and crossings were doubling every Paris street. They are now dropped on both data paths.
- **Name check.** OSM now spells "Corso Il Rossellino" with a capital I, so the street check is case-insensitive.

**Screenshots:** `docs/screenshots/` shows the app (react-native-web at iPhone size) with map geometry read live
from Overture by the in-process server. Place search uses recorded real Nominatim answers.

**Licensing** ([docs/licensing.md](../licensing.md)):
- Commercial print sale is a Produced Work under the ODbL. The OSM attribution is on every print.
- Still to confirm before launch:
  - Overture's own attribution wording (its documentation could not be opened from here);
  - the provenance of the ocean polygons;
  - a production geocoder (public Nominatim is for light use only).

## 3. Test results (this session's final runs)

| Suite | Result |
|---|---|
| `@feltdb/commerce` | 7/7 |
| `@appport/prodigi` | 21/21, 1 skipped (the live-sandbox test, by design) |
| Color Anything | 230/230 (orders 15/15) |
| RoutePrint | 63/63, including 3 new Overture tests: WKB and classification, a range-read fixture through the real `geo:features` action, retries. tsc and native typecheck clean. |
| `npm run evidence` | all checks passed |
| `feltkit deploy --target fly` | built, booted and answered health/capability checks |
| Production build, local | `POST /api/action/geo:features` returned real Overture data |

## 4. Security findings (production review)

| # | Finding | Severity | Status |
|---|---|---|---|
| F1 | A lost vendor submission was re-sent immediately; 5 failures in one burst triggered an automatic refund | high | **fixed**: resend only after `settleSubmission` (5 min), once per pass; after 5 attempts `needs_attention`, no auto-refund. Tested by moving the clock. |
| F2 | Two concurrent checkouts could leave a stored price or md5 that didn't match | medium | **fixed**: compare-and-set on the record version; print key names its content |
| F3 | Owner and tenant were recorded but not enforced; the token was not bound to the app | medium | **fixed** (owner, tenant, app). Tokens still never expire (bearer links for guests; rotate `PRINT_ORDER_SECRET` to revoke). |
| F4 | The quota is per function, so one client can exhaust it for everyone | medium | **open** |
| F5 | No https enforcement on storage, return URL, Stripe base, or Prodigi asset URL | low–medium | **fixed** (http only to localhost) |
| F6 | Storage and configuration errors reached customers | low | **fixed** |
| F7 | A refund could run before the record said "cancelled" | low | **fixed** |
| F8 | An on-hold vendor order with a null id got stuck | low | open |
| F9 | A checkout retry more than 30 minutes after prepare fails until the order is abandoned | low | open |
| F10 | Artwork exposure: the vendor URL lasts 7 days, the upload URL has no size limit, and the failure paths don't delete files | low | open: the 30-day bucket rule covers it |
| F11 | Non-https tracking links reached the app | low | **fixed** |

Correct as reviewed:
- The vendor is reached only after the server reads Stripe's session (paid, amount, currency).
- The client cannot claim payment.
- The artwork URL is signed for one object, server-side, after payment.
- Keys are held only server-side, never logged and never returned.
- Idempotency keys are the order id at Stripe and Prodigi.

## 5. Payment tests

**Tested** with the Stripe and storage stand-ins and the Prodigi simulator:
- checkout;
- confirmation;
- order creation only after payment;
- no duplicate vendor order under concurrent refresh;
- refund once;
- vendor refusal leads to a refund;
- reconcile.

**Not staging-verified.** There is no Stripe test key in this environment; you declined to provide one earlier, and
it was not requested again. [docs/staging.md](../staging.md) lists the exact steps.

## 6. Deployment

- **Done:** a deployment artifact for Fly.io was built and boot-verified locally.
- **Not deployed:** there are no Fly credentials here.
- **Finding:** the generated machine has 512 MB, but a full 18 × 24 in render peaked at 1.16 GB in the evidence
  process. Raise `fly.toml` to 2048 MB before the first deploy (`docs/staging.md`).

## 7. Physical validation: recommended sample set (not ordered)

Prodigi sandbox quotes, delivered to the US by the cheapest method, before tax. Live prices may differ.

| Sample | File | Product | Vendor cost |
|---|---|---|---|
| City | san-francisco-wide-fineart-16x24-portrait.png | Fine art 16 × 24 in | $22.60 |
| Neighbourhood | le-marais-close-poster-18x24-portrait.png | Poster 18 × 24 in | $14.60 |
| Journey | central-park-loop-fineart-12x16-portrait.png | Fine art 12 × 16 in | $21.60 |
| **Minimum set** | | | **$58.80** |
| Optional | dipsea-trail-canvas-16x20-landscape.png | Canvas 16 × 20 in, landscape (tests the wrap and the landscape layout) | $63.40, so **$122.20** with it |

What to check on arrival:
- **Line weights at 1:4 500 (Le Marais)**: do the thinnest lines hold?
- **Text:** the smallest text, the attribution at the page corner.
- **Colour:** water #1e4a66 and paper #f1ede4 against the screen.
- **Crop:** distance from the frame to the trim.
- **Canvas wrap:** MirrorWrap.
- **Paper:** fine art paper against poster paper.

Ordering needs your explicit authorisation, and a Prodigi live account or sandbox-to-live switch.

## 8. Outstanding production blockers

1. **Stripe test key and staging deploy** (with Fly credentials), then run `docs/staging.md` §3.
2. **Prodigi live account.** Live mode is refused until both Stripe and Prodigi are live.
3. **Authorisation for the sample set (§7).**
4. **Machine memory:** 2 GB.
5. **Per-customer quotas (F4).**
6. **A production geocoder:** a commercial OSM geocoder or self-hosted Nominatim.
7. **Overture attribution wording and the ocean polygons' provenance.**
8. **Sales tax decision** (`STRIPE_AUTOMATIC_TAX`), and a privacy policy.
9. **Scheduled reconcile job.**
10. **Publish** `@feltdb/commerce` and `@appport/prodigi` (now vendored tarballs).
11. **FeltKit application-identity invocation** (ADR-0001 §4).
12. **Device run of the native app.** Only react-native-web screenshots exist so far.

## 9. Recommended next steps

1. Provide a Stripe **test** key and Fly access, then run the staging checklist and record the ids in
   `docs/evidence/staging.md`.
2. Authorise the $58.80 sample set. Compare the prints against the files above.
3. Implement ADR-0001 §4 in the FeltKit SDK and move both apps off `localInvoker`.
4. Add per-principal and per-IP quotas, and close F8–F10.
5. Remove Color Anything's direct Prodigi adapter once staging has run the shared path.
