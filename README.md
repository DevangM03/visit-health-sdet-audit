<!-- This README is the complete Part 1 deliverable: the Master SDET Web Audit Report
     (16 documented bugs, severity summary, top-5 architecture risks,
     and an availability incident observed live during testing) with the runnable
     Playwright suite embedded in section 6 and the production baseline run recorded at
     the end. The same suite exists as real files in this repository - see section 6
     for layout and run instructions. -->

# Part 1 — Production Web Audit: `https://getvisitapp.com/`

**SDET Intern Assessment — Visit Health** · Candidate: Devang Maurya · Testing window: 27–28 Jul 2026

> **Disclosure:** Independent QA assessment prepared as part of a hiring assignment
> for Visit Health; findings shared with the company on 28 July 2026.
> All findings are from publicly observable behaviour of the live site (response
> headers, page source, network timing); no authentication bypass, exploitation,
> or intrusive testing was performed.

---

## 0. Scope, Environment & Methodology

| | |
|---|---|
| **Target** | `https://getvisitapp.com/` (public homepage) + primary conversion path (`in.bigin.online` demo form) |
| **Environment** | Chrome 150 / Windows 10 / Desktop 1440×900 (Lighthouse UA: `Chrome/150.0.0.0`) |
| **Artifacts analyzed** | ① Lighthouse 13.3.0 report (desktop, simulated throttling, fetched `2026-07-27T13:52:14Z`) · ② `getvisitapp_com.har` (134 entries, warm-cache load, `onLoad` 511 ms) · ③ `in_bigin_online.har` (demo-form page, 4 entries) · ④ Rendered-DOM `<head>` snapshot · ⑤ Chrome console log |
| **Method** | Every claim below was programmatically extracted from the artifacts (parsers in Appendix A). Nothing is inferred from screenshots or memory. |

**Verification legend** — **Confirmed**: reproducible from artifact evidence quoted in the bug. **Not Verified**: requires authenticated state, back-end access, or field data not present in the artifacts (listed in §3, per the audit guardrails).

**Zero-false-positive discipline applied.** Two claims commonly filed against this page were *rejected* during verification because the evidence contradicts them: (a) "CSP header missing" — a CSP **is** served; the real defect is that it is neutralized by its own directives (BUG-004); (b) "images missing alt text" — all 55 server-rendered `<img>` elements carry `alt` attributes. Reporting what the evidence supports, not what a checklist expects, is the point of this exercise.

---

## 1. Confirmed Baseline (Lighthouse 13.3.0, desktop)

| Category | Score | | Metric | Value | Score |
|---|---|---|---|---|---|
| Performance | **75** | | FCP | 0.7 s | 0.98 |
| Accessibility | **94** | | **LCP** | **5.2 s** | **0.07** |
| Best Practices | **73** | | Speed Index | 1.5 s | 0.85 |
| SEO | **100** | | TBT | 30 ms | 1.00 |
| | | | CLS | 0.012 | 1.00 |
| | | | TTI | 5.3 s | 0.36 |

The signature of this page: **text paints in 0.7 s, but the hero — the thing a visitor came to see — completes at 5.2 s.** The 4.5-second gap is fully explained by BUG-001 and BUG-005 below. Network totals (HAR): 134 requests; cold-load payload 5,148 KiB (Lighthouse `total-byte-weight`); decoded resource weight ≈ 12.5 MB, of which ≈ 8.4 MB (67 %) originates from YouTube/Google third parties.

---

## 2. Confirmed Bugs

### BUG-001 Hero (LCP) image is undiscoverable, low-priority, oversized, and hydration-gated — LCP 5.2 s
- **Severity:** Critical
- **Category:** Performance
- **Affected URL:** https://getvisitapp.com/
- **Environment:** Chrome 150 / Windows 10 / Desktop (1440x900)
- **Evidence:**
  - Lighthouse metric: `largest-contentful-paint: 5.2 s (score 0.07, numericValue 5158.05)`; LCP element node: `body > div > section#hero` — `<section id="hero" class="common_hero-section____WUc">`.
  - Lighthouse `lcp-discovery-insight` checklist: `"fetchpriority=high should be applied": false` · `"Request is discoverable in initial document": false`.
  - CSS chunk `/_next/static/css/bf4afe5bb3d144b4.css` (HAR body): `.common_hero-section____WUc{...background-image:url(/_next/static/media/homeBackground.0697865e.png);background-size:cover;...}` — the LCP visual is a **CSS background**, so the browser cannot request it until that stylesheet is downloaded and parsed.
  - That same stylesheet appears in `render-blocking-insight` (13,240 B ineligible chunk set, ~229 ms).
  - HAR entry for `homeBackground.0697865e.png`: `image/png`, **355 KB**, `_priority: "Low"`, initiator = parser of `bf4afe5bb3d144b4.css`.
  - Lighthouse `lcp-breakdown-insight`: TTFB 154.6 ms + resource load delay 220.5 ms + resource load 449.2 ms + **element render delay 1,533.6 ms** — the render delay is the hydration/data gate (see BUG-005: hero copy hydrates behind client-side `/api/lpHero`).
- **Steps to Reproduce:**
  1. Open https://getvisitapp.com/ in Chrome 150 desktop, cold cache, DevTools → Performance.
  2. Run Lighthouse (desktop preset).
  3. Observe LCP ≈ 5.2 s attributed to `section#hero`; in the Network panel note `homeBackground.0697865e.png` requested at priority *Low*, initiated by a CSS file, not the document.
- **Expected Result:** LCP resource declared in the initial HTML (`<img>`/`preload`), fetched at *High/Highest* priority, ≤ ~150 KB in AVIF/WebP; LCP ≤ 2.5 s.
- **Actual Result:** 355 KB PNG discovered only via a render-blocking CSS chain at *Low* priority, painted after a 1.53 s hydration delay; LCP 5.2 s (score 0.07).
- **Business Impact:** LCP is a Core Web Vitals ranking input and the strongest lab correlate of bounce on landing pages; industry data (Google/Deloitte "Milliseconds Make Millions") consistently shows measurable conversion loss per additional second of hero delay. Every paid click Visit Health buys lands on a hero that arrives 4.5 s after the text shell.
- **Why Basic Testing Misses This:** A manual tester on office Wi-Fi with a warm cache sees the hero "instantly" (this HAR's warm `onLoad` was 511 ms) and files no bug. Only instrumented tooling — a buffered `largest-contentful-paint` PerformanceObserver, request-priority capture, and throttled Lighthouse — exposes that the *first* visit is slow and *why*.
- **Suggested Fix:**

  Replace the CSS background with a prioritized, optimized `next/image` (keeps `object-fit: cover` semantics, restores discoverability + priority + modern format in one change):

  ```tsx
  // app/(frontend)/components/Hero.tsx
  import Image from 'next/image';
  import heroBg from '@/public/media/homeBackground.png'; // let next/image emit AVIF/WebP

  export function Hero() {
    return (
      <section id="hero" className={styles.heroSection}>
        <Image
          src={heroBg}
          alt=""                    // decorative backdrop
          fill
          priority                  // emits <link rel=preload> in initial HTML
          fetchPriority="high"      // -> Chrome priority: Highest
          sizes="100vw"
          quality={70}
          placeholder="blur"
          style={{ objectFit: 'cover', objectPosition: '50%', zIndex: -1 }}
        />
        {/* hero copy — server-render it (see BUG-005) so paint isn't hydration-gated */}
      </section>
    );
  }
  ```

  If the CSS background must stay temporarily, at minimum make it discoverable and prioritized from the document:

  ```tsx
  // app/(frontend)/layout.tsx  (App Router)
  <link
    rel="preload"
    as="image"
    href="/_next/static/media/homeBackground.avif"
    fetchPriority="high"
    imageSizes="100vw"
  />
  ```

  And re-encode the asset (355 KB PNG → target ≤ 120 KB): `npx sharp-cli -i homeBackground.png -o homeBackground.avif --avif.quality 55`.
- **Regression Test Strategy:** `tests/performance.lcp.spec.ts` (suite, §6) asserts three deterministic invariants — LCP under an unthrottled 3 s budget, hero image URL present in the *server* HTML, and hero image modern-format-or-≤200 KB — plus a throttled gate in CI via Lighthouse CI (`largest-contentful-paint maxNumericValue: 2500`, `lighthouserc.json`).

---

### BUG-002 Server-rendered YouTube iframe with video ID `0` — permanently broken player shipped to every visitor
- **Severity:** High
- **Category:** Functional
- **Affected URL:** https://getvisitapp.com/
- **Environment:** Chrome 150 / Windows 10 / Desktop (1440x900)
- **Evidence:**
  - Server HTML (HAR, document body): `<iframe class="common_video-iframe__nOgjT" src="https://www.youtube.com/embed/0" title="Visit Health - Corporate Healthcare" allow="accelerometer; autoplay; ..." allowFullScreen="">` — the ID `0` is baked into the SSR payload, i.e. it comes from the CMS/data layer, not a client race.
  - HAR: `GET https://www.youtube.com/embed/0` → **200**, 136 KB document, initiator `{"type":"parser","url":"https://getvisitapp.com/"}`; YouTube then answers a 200 shell that renders "Video unavailable".
  - Lighthouse `third-party-cookies` item URLs include `https://www.youtube.com/embed/0` — the broken embed still sets tracking cookies.
- **Steps to Reproduce:**
  1. `curl -s https://getvisitapp.com/ | grep -o 'youtube.com/embed/[^"?]*'` → returns `youtube.com/embed/0`.
  2. Load the page; scroll to the "Visit Health - Corporate Healthcare" video block.
- **Expected Result:** A valid 11-character YouTube ID (`/^[A-Za-z0-9_-]{11}$/`) or, when the CMS field is empty, no player rendered at all.
- **Actual Result:** A dead player ("Video unavailable") that still downloads the full YouTube runtime and sets third-party cookies. A falsy `videoId` (0/undefined) from the CMS is string-interpolated straight into the URL.
- **Business Impact:** A visibly broken marketing video on the flagship page of a health-tech company erodes trust at the exact moment of evaluation, and the dead embed still costs the user megabytes and cookies (BUG-003).
- **Why Basic Testing Misses This:** The block *looks* like a normal dark video thumbnail until clicked; manual smoke tests rarely click every embed, and no console error is thrown. An SDET contract test on the SSR payload (`/embed/<id>` must match the YouTube ID grammar) catches it in milliseconds and would have blocked the CMS entry at publish time.
- **Suggested Fix:**

  ```tsx
  // components/VideoEmbed.tsx — validate at the boundary, render nothing on bad data
  const YT_ID = /^[A-Za-z0-9_-]{11}$/;

  export function VideoEmbed({ videoId, title }: { videoId?: string | number; title: string }) {
    const id = String(videoId ?? '');
    if (!YT_ID.test(id)) {
      if (process.env.NODE_ENV !== 'production') {
        console.error(`VideoEmbed: invalid YouTube id "${id}" — component not rendered`);
      }
      return null; // fail closed, never ship /embed/0
    }
    return <LiteYouTubeEmbed id={id} title={title} />; // see BUG-003 fix
  }
  ```

  Harden the source, not just the sink — Payload CMS field validation so bad data can't be published:

  ```ts
  // payload/collections/LandingPage.ts
  {
    name: 'youtubeVideoId',
    type: 'text',
    validate: (v?: string) =>
      !v || /^[A-Za-z0-9_-]{11}$/.test(v) || 'Must be an 11-character YouTube video ID',
  }
  ```
- **Regression Test Strategy:** `tests/functional.video-embeds.spec.ts` — the embed is asserted at two layers: the **SSR payload** must contain no invalid `/embed/<id>` (fails today on `/embed/0`), and every `iframe[src*="youtube"]` in the **hydrated DOM** must match the 11-char ID grammar (passes today: client-side hydration patches the broken `src` after boot, which is exactly why a DOM-only check is insufficient — see the baseline-run note at the end of this report); runs on every PR.

---

### BUG-003 Two eager YouTube embeds pull ~8.4 MB and set 15 third-party cookies before any user intent
- **Severity:** High
- **Category:** Performance (with a privacy/compliance dimension)
- **Affected URL:** https://getvisitapp.com/
- **Environment:** Chrome 150 / Windows 10 / Desktop (1440x900)
- **Evidence:**
  - HAR: 18 requests to `www.youtube.com` on initial load, without any click. The player stack is fetched **twice** (once per iframe): `player_embed_es6/.../base.js` 1,560 KB ×2 · `ytembeds .../js` 682 KB ×2 and 432 KB ×2 · `www-player.css` 513 KB ×2 · ytembeds CSS 481 KB ×2 — the five duplicated pairs alone decode to **≈ 7.3 MB**. Combined YouTube + Google ad/analytics origins: 29 requests ≈ 8.4 MB decoded.
  - Lighthouse `third-party-cookies`: **"15 cookies found"** — `__Secure-3PSIDTS`, `__Secure-3PSID`, `__Secure-3PAPISID`, `__Secure-3PSIDCC` (youtube.com), `IDE` (`static.doubleclick.net/instream/ad_status.js`), etc.; `inspector-issues` flags the same as Chrome *Cookie* issues.
  - Lighthouse `font-display-insight`: the Roboto webfonts pulled in by YouTube's player CSS load without `font-display` (30 ms penalty) — collateral cost of the eager embed.
- **Steps to Reproduce:**
  1. Cold-load the homepage with DevTools → Network filtered to `youtube`.
  2. Do not interact. Observe the full player runtime downloading twice and Application → Cookies populating `.youtube.com` / `.doubleclick.net`.
- **Expected Result:** A click-to-play facade (thumbnail + button) with zero YouTube network traffic and zero ad-tech cookies until the visitor presses play; `youtube-nocookie.com` after consent.
- **Actual Result:** Full double player runtime + DoubleClick ad-status beacon + 15 tracking cookies on mere page view, one of the two players being permanently broken (BUG-002).
- **Business Impact:** Bandwidth cost is borne by every visitor (majority-India audience on metered mobile data); TTI is 5.3 s partly on this weight. Setting ad-tech cookies pre-consent is exposure under India's DPDP Act 2023 (and GDPR for EU traffic) — for a healthcare brand this is a board-level risk category, flagged here as engineering evidence for legal review.
- **Why Basic Testing Misses This:** Nothing is visually wrong — the videos *work*. The cost lives entirely in the network/cookie layer, visible only to instrumentation that counts third-party bytes and inspects the cookie jar pre-interaction.
- **Suggested Fix:**

  ```tsx
  // Facade pattern: ~2 KB until the user actually presses play
  import LiteYouTubeEmbed from 'react-lite-youtube-embed';
  import 'react-lite-youtube-embed/dist/LiteYouTubeEmbed.css';

  <LiteYouTubeEmbed
    id={videoId}
    title="Visit Health — Corporate Healthcare"
    poster="hqdefault"
    cookie={false}           // www.youtube-nocookie.com
    params="rel=0&modestbranding=1"
  />
  ```

  Result: initial load fetches only a `i.ytimg.com` thumbnail (~25 KB); the multi-MB runtime and any cookies happen on explicit play — aligning consent with intent.
- **Regression Test Strategy:** `tests/functional.video-embeds.spec.ts` — two contract tests that must stay green forever: (1) zero requests to `youtube.com|ytimg|doubleclick|ggpht` during load-without-interaction; (2) `context.cookies()` contains zero cookies on those domains pre-interaction. Both fail on today's build by design.

---

### BUG-004 CSP neutralized by `'unsafe-inline' 'unsafe-eval'` + wildcard `https:`; COOP and Permissions-Policy absent
- **Severity:** High
- **Category:** Security
- **Affected URL:** https://getvisitapp.com/ (all responses from the origin)
- **Environment:** Chrome 150 / Windows 10 / Desktop (1440x900)
- **Evidence:** Response headers of `GET /` (HAR, verbatim):
  - `Content-Security-Policy: default-src 'self'; img-src 'self' https: data: blob:; script-src 'self' 'unsafe-inline' 'unsafe-eval' https://www.googletagmanager.com ...; style-src 'self' 'unsafe-inline' ...; connect-src 'self' https: ...; frame-src 'self' https:; media-src 'self' https:;`
  - No `Cross-Origin-Opener-Policy` header. No `Permissions-Policy` header. (Positively present: `Strict-Transport-Security: max-age=31536000; includeSubDomains; preload`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`.)
  - Lighthouse Best Practices category: **0.73**.
  - Fingerprint disclosure: `Server: nginx/1.18.0 (Ubuntu)` and `X-Powered-By: Next.js, Payload` advertise the exact stack to attackers.
- **Steps to Reproduce:**
  1. `curl -sI https://getvisitapp.com/ | grep -iE 'content-security|cross-origin|permissions|server|x-powered'`.
  2. Observe the directives above; confirm COOP/Permissions-Policy are absent.
- **Expected Result:** Nonce/hash-based `script-src` (no `unsafe-inline`, no `unsafe-eval`), enumerated `connect-src`/`frame-src` origins, `Cross-Origin-Opener-Policy: same-origin`, an explicit `Permissions-Policy`, and suppressed stack-fingerprint headers.
- **Actual Result:** A CSP that permits any inline script and `eval` — i.e., it does not mitigate XSS, the primary threat CSP exists for — while `frame-src https:` / `connect-src https:` allow framing from and exfiltration to *any* HTTPS origin. Missing COOP leaves the window exposed to cross-origin window-handle attacks (e.g., tab-nabbing/XS-Leaks patterns).
- **Business Impact:** A health-benefits platform is a high-value phishing/XSS target; a permissive CSP converts any single injected script (via a compromised third party or stored-XSS in CMS content) into full page compromise. This is the kind of finding that appears verbatim in security due-diligence reports.
- **Why Basic Testing Misses This:** The site *has* a CSP header, so a checkbox audit passes it. Judging the *content* of the policy against the threat model requires security-literate tooling — exactly what a CI header-contract test provides.
- **Suggested Fix:**

  Nonce-based strict CSP via Next.js middleware (App Router pattern):

  ```ts
  // middleware.ts
  import { NextRequest, NextResponse } from 'next/server';

  export function middleware(req: NextRequest) {
    const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
    const csp = [
      `default-src 'self'`,
      `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' https://www.googletagmanager.com`,
      `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com`, // tighten next: style nonces
      `img-src 'self' data: blob: https://visit-public.s3.ap-south-1.amazonaws.com https://i.ytimg.com`,
      `font-src 'self' https://fonts.gstatic.com`,
      `connect-src 'self' https://www.google-analytics.com https://visithealth-widget-419472898266.asia-south1.run.app`,
      `frame-src 'self' https://www.youtube-nocookie.com https://in.bigin.online`,
      `object-src 'none'`, `base-uri 'self'`, `frame-ancestors 'self'`,
    ].join('; ');

    const headers = new Headers(req.headers);
    headers.set('x-nonce', nonce);
    const res = NextResponse.next({ request: { headers } });
    res.headers.set('Content-Security-Policy', csp);
    return res;
  }
  ```

  Static hardening headers + fingerprint suppression at the edge:

  ```nginx
  # /etc/nginx/sites-available/getvisitapp.conf
  server_tokens off;
  proxy_hide_header X-Powered-By;
  add_header Cross-Origin-Opener-Policy "same-origin" always;
  add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), interest-cohort=()" always;
  ```

  Note: removing `'unsafe-eval'` requires confirming no dependency calls `eval`/`new Function` (Not Verified from client artifacts — needs a source pass); ship in `Content-Security-Policy-Report-Only` first with a `report-to` endpoint, then enforce.
- **Regression Test Strategy:** `tests/security.headers.spec.ts` — asserts CSP exists, contains no `'unsafe-eval'`, pairs any `'unsafe-inline'` with nonce/hash/`strict-dynamic`, and that COOP `same-origin`, Permissions-Policy, XCTO, HSTS, Referrer-Policy are present. Runs on every PR; also gate `csp-xss` in Lighthouse CI.

---

### BUG-005 Marketing-content API layer: duplicate fetches × trailing-slash 308s × zero compression × zero cacheability
- **Severity:** High
- **Category:** Performance / DOM-adjacent architecture (client data layer)
- **Affected URL:** https://getvisitapp.com/ → `/api/clients`, `/api/testimonies`, `/api/lpHero`, `/api/news`
- **Environment:** Chrome 150 / Windows 10 / Desktop (1440x900)
- **Evidence (single page load, HAR):**
  - **Six 308 redirects** — every API call is issued without the trailing slash Payload requires, e.g. `GET /api/clients?depth=1&limit=100&sort=rank` → `308 Location: /api/clients/?depth=1&limit=100&sort=rank` (same for `testimonies` ×2, `lpHero`, `news`).
  - **Duplicate fetches** — `/api/clients/` (66 KB) requested **twice**; `/api/testimonies/` (24 KB) **twice**; all four initiated by the same chunk `app/(frontend)/page-9b3c3513db10178e.js` within a 15 ms window (initiator stacks in HAR).
  - **No compression** — every JSON response has no `Content-Encoding` (66 KB, 24 KB, 24 KB, 15 KB raw), and **no Cache-Control** (6 responses without the header). Consequence measured in this warm-cache HAR: while scripts/images served from disk cache (0 transfer), **JSON alone re-transferred 204 KB** — the API layer is the only thing the repeat visitor re-downloads, in duplicate, uncompressed, through redirects.
  - The hero's copy also hydrates behind client-side `/api/lpHero`, which is the `elementRenderDelay` feeding BUG-001.
- **Steps to Reproduce:**
  1. Load the homepage with DevTools → Network, filter `api`.
  2. Observe 4 logical resources producing 10 requests (6× 308 + 4 duplicated 200s), `Content-Encoding` column empty.
- **Expected Result:** Static marketing content (client logos, testimonials, hero copy, news) fetched **once**, server-side, at the canonical URL, compressed, with `s-maxage`/SWR caching — ideally never fetched from the browser at all.
- **Actual Result:** 10 client-side round trips per view for content that changes weekly, with ~90 KB of avoidable duplicate payload and 6 avoidable redirect RTTs, on every single visit including warm-cache ones.
- **Business Impact:** Direct LCP contribution (hero data on the client), server cost (Payload/Mongo hit twice per view per resource with zero cache shielding), and pure bandwidth waste at audience scale.
- **Why Basic Testing Misses This:** The rendered page is pixel-identical whether the data arrived once or twice, compressed or not, redirected or not. Only request-ledger analysis (HAR diffing / a `NetworkRecorder` in CI) exposes duplication, encoding, and redirect chains.
- **Suggested Fix:**

  **(a) Architectural (root cause):** fetch in React Server Components via Payload's Local API — zero browser API traffic, hero server-rendered (also collapses BUG-001's render delay):

  ```tsx
  // app/(frontend)/page.tsx — Server Component
  import { getPayload } from 'payload';
  import config from '@payload-config';

  export const revalidate = 300; // ISR: regenerate at most every 5 min

  export default async function Home() {
    const payload = await getPayload({ config });
    const [hero, clients, testimonies, news] = await Promise.all([
      payload.find({ collection: 'lpHero', limit: 1 }),
      payload.find({ collection: 'clients', depth: 1, limit: 100, sort: 'rank' }),
      payload.find({ collection: 'testimonies', depth: 2, limit: 100 }),
      payload.find({ collection: 'news', depth: 1, limit: 100, sort: '-rank' }),
    ]);
    return <HomeView {...{ hero, clients, testimonies, news }} />;
  }
  ```

  **(b) Tactical hardening for any remaining browser calls** — canonical URLs + dedup + cache:

  ```ts
  // lib/cms.ts
  const get = (path: string) =>
    fetch(`/api/${path}/`, { next: { revalidate: 300 } }); // trailing slash: no 308
  // client side, if unavoidable: SWR/React Query keyed on URL dedupes StrictMode/multi-consumer fetches
  ```

  ```nginx
  # nginx: compress + edge-cache the read-only content API
  gzip on; gzip_comp_level 5; gzip_min_length 1024;
  gzip_types application/json application/javascript text/css image/svg+xml;
  # (preferred: brotli module — br typically ~15-20% smaller than gzip on JSON)

  location /api/ {
    proxy_pass http://payload_upstream;
    add_header Cache-Control "public, s-maxage=300, stale-while-revalidate=86400" always;
  }
  ```

  Expected effect on the 66 KB clients payload: gzip → ~9–12 KB, fetched once, redirect-free.
- **Regression Test Strategy:** `tests/network.api-efficiency.spec.ts` — three permanent contracts per page load: zero 308s under `/api/`, every JSON > 1 KB carries `gzip|br|zstd`, zero duplicate identical `/api/*` GETs. All three fail on today's production by design.


---

### BUG-006 All 43 S3 media objects served with no `Cache-Control`, in legacy formats, at up to 25× displayed resolution
- **Severity:** High
- **Category:** Performance
- **Affected URL:** https://getvisitapp.com/ → `visit-public.s3.ap-south-1.amazonaws.com/blogs/*`
- **Environment:** Chrome 150 / Windows 10 / Desktop (1440x900)
- **Evidence:**
  - HAR header sweep: **43 of 43** responses from `visit-public.s3.ap-south-1.amazonaws.com` have **no `Cache-Control` header at all**.
  - Lighthouse `cache-insight` (score 0): "Use efficient cache lifetimes — **Est savings of 2,154 KiB**", every listed item at `cacheLifetimeMs: 0`, e.g. `Thyssenkrupp_AG_Logo_2015.svg.png` 162,541 B · `Godrej_Logo.svg.png` 121,995 B · `3M_wordmark.svg.png` 110,188 B · `Chegg-Logo.jpg` 106,419 B.
  - Lighthouse `image-delivery-insight` (Est savings **1,748 KiB**): "This image file is larger than it needs to be (**2560×1979**) for its displayed dimensions (~100 px logo rail)"; format findings: "Using a modern image format (WebP, AVIF)... could improve" on PNG after PNG. HAR format census: **50 PNG (2,264 KB) vs 0 WebP/AVIF**.
  - HAR: **zero** requests to `/_next/image` — the Next.js image optimizer is completely bypassed for CMS media.
- **Steps to Reproduce:**
  1. `curl -sI "https://visit-public.s3.ap-south-1.amazonaws.com/blogs/Godrej_Logo.svg.png" | grep -i cache-control` → no output.
  2. Reload the page twice with DevTools open; watch the logo rail revalidate/refetch instead of hitting a long-lived cache.
- **Expected Result:** CMS media behind a CDN with `Cache-Control: public, max-age=31536000, immutable` (versioned keys), resized to display dimensions, delivered as AVIF/WebP via `next/image`.
- **Actual Result:** Full-resolution corporate-logo PNGs (a 2560 px 3M wordmark for a ~75 px slot) fetched from raw S3 in ap-south-1 with browser-heuristic caching only — ~2.1 MiB of re-downloadable weight per uncached view.
- **Business Impact:** Repeat-visit and multi-page experience pays the full media bill every time; S3 GET/egress costs scale linearly with traffic that a CDN + `immutable` would absorb; the logo rail is the social-proof section of the page and it is the heaviest, slowest-cached content on it.
- **Why Basic Testing Misses This:** Images "look fine". Cache lifetime, natural-vs-displayed dimensions, and format economics are invisible without header inspection and byte accounting — HAR-level analysis, not eyeball QA.
- **Suggested Fix:**

  Backfill headers on existing objects and set them at upload time:

  ```bash
  aws s3 cp s3://visit-public/blogs/ s3://visit-public/blogs/ \
    --recursive --metadata-directive REPLACE \
    --cache-control "public, max-age=31536000, immutable" \
    --content-type-maps auto
  ```

  Route CMS media through the Next image pipeline (resizing + AVIF/WebP + long-cache in one move):

  ```ts
  // next.config.ts
  images: {
    remotePatterns: [{ protocol: 'https', hostname: 'visit-public.s3.ap-south-1.amazonaws.com' }],
    formats: ['image/avif', 'image/webp'],
    minimumCacheTTL: 2678400,
  }
  ```

  ```tsx
  <Image src={client.logo.url} alt={client.name} width={150} height={70}
         sizes="150px" style={{ objectFit: 'contain' }} />
  ```

  Then put CloudFront (or the existing edge) in front of the bucket so cache shielding happens before India-region S3. Longer term: generate sized renditions at upload in Payload (`sharp`) so originals never ship.
- **Regression Test Strategy:** `tests/network.caching.spec.ts` — every 200 from the S3 host must carry `max-age ≥ 86400`; Lighthouse CI keeps `image-aspect-ratio`/byte-weight budgets. Fails on all 43 objects today.

---

### BUG-007 First-party chat widget: 536 KB uncompressed, uncacheable, 60 % unused, loaded on every view from a bare Cloud Run origin
- **Severity:** Medium
- **Category:** Performance
- **Affected URL:** https://getvisitapp.com/ → `visithealth-widget-419472898266.asia-south1.run.app`
- **Environment:** Chrome 150 / Windows 10 / Desktop (1440x900)
- **Evidence:**
  - HAR: `visithealth-widget.umd.cjs` — 536 KB, `Cache-Control: (none)`, `Content-Encoding: (none)`; `visithealth-widget.css` — 35 KB, same; loader 1 KB, same.
  - Lighthouse `unused-javascript`: widget bundle **325 KB of 535 KB unused** (top offender on the page); `cache-insight`: 549,248 wasted bytes at `cacheLifetimeMs: 0`.
  - Telemetry observed (HAR): `POST /events` `{"event":"widget.loaded", "session_id":"session-1785160355528-…","visitor_id":"visitor-1785153989854-…"}` and `widget.bubble_shown` — the `visitor_id` timestamp predates the session by ~1.8 h, i.e. a **persistent cross-session identifier** is stored and beaconed on page load (compliance review item alongside BUG-003).
  - Credit where due: the loader is preloaded **with Subresource Integrity** (`integrity="sha384-…"`) — that part is done right and should be preserved through the fix.
- **Steps to Reproduce:** Load the homepage; in DevTools → Network filter `run.app`; inspect response headers of `visithealth-widget.umd.cjs`.
- **Expected Result:** Widget served from a CDN/edge with `immutable` versioned URLs, Brotli-compressed (~120–150 KB over the wire), code-split so the conversation UI loads on first interaction, and telemetry gated on consent.
- **Actual Result:** The single largest first-party-controlled script on the page re-downloadable at full size on every cold view, with 60 % of it never executing, initialized before any user intent.
- **Business Impact:** This origin is Visit Health's own product surface — its delivery discipline is a demo of the company's engineering to every prospect. It is also the cheapest big win: three response headers recover half a megabyte per uncached view.
- **Why Basic Testing Misses This:** The chat bubble appears and works; nothing on screen reveals that the payload is uncompressed, uncached, and mostly dead code. Coverage tooling (`unused-javascript`) and header assertions are SDET territory.
- **Suggested Fix:**

  Cloud Run responses (Express example) — or front with Cloud CDN/Cloudflare:

  ```ts
  import compression from 'compression';
  app.use(compression({ threshold: 1024 })); // brotli via CDN preferred
  app.use('/assets', express.static('dist', {
    immutable: true, maxAge: '365d',          // serve versioned files: widget.v2026-07.js
  }));
  ```

  Loader: defer boot to idle/interaction and split the heavy UI:

  ```js
  // visithealth-widget-loader.js
  const boot = () => import('https://cdn.getvisitapp.com/widget/core.v1.js'); // ~40 KB shell
  ('requestIdleCallback' in window ? requestIdleCallback : setTimeout)(boot, { timeout: 4000 });
  // conversation UI chunk loads on bubble click, not before
  ```
- **Regression Test Strategy:** `tests/network.caching.spec.ts` (`widget bundle is cacheable and compressed`): widget JS/CSS must carry `max-age ≥ 3600` and, when > 10 KB, a real `Content-Encoding`. Fails today on all three assets.

---

### BUG-008 Entire origin negotiates HTTP/1.1 — a six-lane bridge for a 53-request same-origin waterfall
- **Severity:** Medium
- **Category:** Performance (infrastructure)
- **Affected URL:** https://getvisitapp.com/ (origin-wide)
- **Environment:** Chrome 150 / Windows 10 / Desktop (1440x900)
- **Evidence:**
  - Lighthouse `modern-http-insight` (score 0.5) lists the document and same-origin assets on `http/1.1`: `https://getvisitapp.com/`, both `next/font` woff2 files, all preloaded SVG/PNG media, etc.
  - Response header `Server: nginx/1.18.0 (Ubuntu)`; HAR shows **53 requests** to the `getvisitapp.com` host in one load — under HTTP/1.1 Chrome serializes these over ~6 connections.
- **Steps to Reproduce:** DevTools → Network → right-click columns → enable *Protocol* → reload. Same-origin rows read `http/1.1`.
- **Expected Result:** `h2` (ideally `h3`) so the 53 same-origin requests multiplex over one connection with header compression and sane prioritization.
- **Actual Result:** Head-of-line queuing across ~6 TCP connections; the priority signals the browser sends (relevant to BUG-001's *Low*-priority hero) degrade, and every connection pays its own TLS setup.
- **Business Impact:** A tax on literally every same-origin byte, compounding worst on the high-RTT mobile networks of the core Indian audience.
- **Why Basic Testing Misses This:** Protocol negotiation is invisible in the UI; the *Protocol* column isn't even shown by default. It surfaces only in Lighthouse/HAR analysis.
- **Suggested Fix:**

  ```nginx
  # nginx ≥ 1.25 syntax
  server {
      listen 443 ssl;
      http2 on;                       # (on 1.18: `listen 443 ssl http2;`)
      # optional, nginx ≥ 1.25 with QUIC build:
      # listen 443 quic reuseport;
      # add_header Alt-Svc 'h3=":443"; ma=86400' always;
      server_name getvisitapp.com;
      ...
  }
  ```

  nginx 1.18 (Ubuntu 20.04) is also past its maintenance window — pair the protocol change with an upgrade to a current stable line as a security-hygiene item.
- **Regression Test Strategy:** `tests/network.protocol.spec.ts` reads `PerformanceNavigationTiming.nextHopProtocol` for the document and `/_next/static/*` resources and asserts membership in `{h2, h3}`. Fails today.

---

### BUG-009 Preload spray: 13 `as="image"` preloads including footer social icons; `/images/Group-39444.png` preloaded but never rendered
- **Severity:** Medium
- **Category:** Performance / DOM Structure
- **Affected URL:** https://getvisitapp.com/
- **Environment:** Chrome 150 / Windows 10 / Desktop (1440x900)
- **Evidence:**
  - Console log (3 identical entries): `The resource https://getvisitapp.com/images/Group-39444.png was preloaded using link preload but not used within a few seconds from the window's load event.`
  - Rendered `<head>`: **13** `<link rel="preload" as="image">` tags, including `/footer-icons/Facebook.svg`, `Instagram (filled).svg`, `bxl_linkedin.svg`, `ion_logo-x.svg`, `QR.36ddfeef.png`, `app.84b792e3.png`, `google.3aafb7bf.png` — footer/below-the-fold assets competing for early bandwidth against the LCP image.
  - Server-HTML grep: `Group-39444.png` occurs **only** inside JSON-LD (`"primaryImageOfPage":{"@type":"ImageObject","url":"…/Group-39444.png"}`) — it is never an `<img>` or CSS background, so the preload can never be "used". HAR confirms the fetch happens anyway (3.9 KB, priority Low).
- **Steps to Reproduce:** Load the homepage with the console open; observe the warning ×3. Inspect `document.querySelectorAll('link[rel=preload][as=image]').length` → 13.
- **Expected Result:** Preload is reserved for the 1–2 truly critical above-the-fold images (i.e., the hero, per BUG-001); structured-data image URLs need no preload; footer icons load lazily when scrolled to.
- **Actual Result:** Early-bandwidth budget spent on social icons and an image the page never paints, while the actual LCP image sits at priority *Low* — the priority scheme is exactly inverted.
- **Business Impact:** Small bytes, wrong order: preloads contend with the hero during the first RTTs, contributing to BUG-001; the console warning also signals config rot (likely `priority` set on many `next/image` instances or a copy-pasted head).
- **Why Basic Testing Misses This:** The page renders identically; the defect exists only in fetch ordering and a console warning nobody reads in manual passes. Automated "every preload must be painted" assertions catch it instantly.
- **Suggested Fix:**

  ```tsx
  // Only the LCP image earns priority. Everything below the fold: default lazy.
  <Image src={heroBg} priority fetchPriority="high" ... />        // hero ONLY
  <Image src="/footer-icons/Facebook.svg" width={24} height={24} alt="Facebook" /> // no priority
  ```

  Remove the manual `<link rel="preload" as="image" href="/images/Group-39444.png">`; the JSON-LD reference needs no network hint. Audit for stray `priority` props: `grep -rn "priority" app/ components/ | grep -i image`.
- **Regression Test Strategy:** `tests/dom.resource-hints.spec.ts` — (1) every `as=image` preload must be painted (img `currentSrc` or any computed `background-image`); (2) image-preload count ≤ 4. Both fail today.

---

### BUG-010 Dead connection hints: `preconnect` + `dns-prefetch` to `cms.getvisitapp.net`, a host the page never contacts
- **Severity:** Low
- **Category:** Performance / DOM Structure
- **Affected URL:** https://getvisitapp.com/
- **Environment:** Chrome 150 / Windows 10 / Desktop (1440x900)
- **Evidence:** Rendered `<head>` contains `<link rel="preconnect" href="https://cms.getvisitapp.net" crossorigin="anonymous">` and `<link rel="dns-prefetch" href="https://cms.getvisitapp.net">`; the HAR's complete host census (all 134 entries) contains **zero** requests to `cms.getvisitapp.net` — content now comes from same-origin `/api/*` (BUG-005), so this is a fossil of a previous architecture.
- **Steps to Reproduce:** Load the page; in DevTools → Network confirm no request to `cms.getvisitapp.net` despite the hints in `<head>`.
- **Expected Result:** Connection hints only for origins actually used in the first seconds (currently: `fonts.gstatic.com` qualifies; the widget origin would too).
- **Actual Result:** The browser spends DNS + TCP + TLS on a socket that is never used, during the most contended phase of the load.
- **Business Impact:** Marginal per-view cost, but it is dead configuration on the critical path — the kind of drift that accumulates.
- **Why Basic Testing Misses This:** Zero visual or functional symptom; requires cross-referencing declared hints against the actual request ledger.
- **Suggested Fix:** Delete both tags from the layout head. Add a lint-style CI rule via the regression test below so future dead hints can't land.
- **Regression Test Strategy:** `tests/dom.resource-hints.spec.ts` (`every declared preconnect/dns-prefetch host is contacted`) diffs declared hint hosts against the recorded host set of the load. Fails today on `cms.getvisitapp.net`.


---

### BUG-011 Duplicate `<meta charset="utf-8">` in the live DOM — and zero in the server HTML
- **Severity:** Low
- **Category:** DOM Structure
- **Affected URL:** https://getvisitapp.com/
- **Environment:** Chrome 150 / Windows 10 / Desktop (1440x900)
- **Evidence:**
  - Rendered-DOM snapshot, line 1: `<meta charset="utf-8"><meta charset="utf-8">` — two adjacent identical tags (columns 6 and 28 of the serialized head).
  - The server HTML body captured in the HAR contains **zero** `<meta charset` occurrences — both tags are injected client-side, meaning (a) the initial bytes rely on the transport layer alone for encoding, and (b) two head-management code paths are independently inserting the same tag (a hydration/head-dedup defect, commonly a hand-rolled `<meta>` in a component alongside the framework's own metadata emission).
- **Steps to Reproduce:** `document.querySelectorAll('meta[charset]').length` → `2` on the live page; `curl -s https://getvisitapp.com/ | grep -c '<meta charset'` → `0`.
- **Expected Result:** Exactly one `<meta charset="utf-8">`, emitted **server-side within the first 1,024 bytes** (the HTML spec's window for pre-scan encoding detection).
- **Actual Result:** None at parse time, two after hydration.
- **Business Impact:** Low direct risk today (headers likely declare UTF-8), but it is a visible symptom of duplicated head management — the same duplication mechanism can and does produce heavier problems (see the preload spray, BUG-009). Standards violation: only one `charset` declaration is permitted per document.
- **Why Basic Testing Misses This:** Both states render identically; only DOM assertions and raw-payload inspection reveal the mismatch between server and client head.
- **Suggested Fix:** Emit the charset once from the root layout and delete any component-level `<meta charSet>`:

  ```tsx
  // app/layout.tsx — Next.js App Router emits charset from metadata; ensure no
  // component additionally renders <meta charSet="utf-8" /> (grep and remove).
  export const metadata = { title: '...', description: '...' };
  ```

  `grep -rn "charSet" app/ components/` to locate the duplicate injector.
- **Regression Test Strategy:** `tests/dom.resource-hints.spec.ts` (`exactly one <meta charset>, declared in the first 1024 bytes`) asserts both the count in the live DOM and the position in the raw server payload. Fails on both halves today.

---

### BUG-012 No `<main>` landmark — screen-reader users have no "skip to content" anchor
- **Severity:** Medium
- **Category:** Accessibility
- **Affected URL:** https://getvisitapp.com/
- **Environment:** Chrome 150 / Windows 10 / Desktop (1440x900)
- **Evidence:** Lighthouse/axe `landmark-one-main` **score 0** — "Document does not have a main landmark", flagged at the document root (`<html lang="en" class="__variable_f367f3 …">`). The page is composed of bare `<section>`/`<div>` blocks (`section#hero`, `section#clients`, …) with no `<main>` wrapper.
- **Steps to Reproduce:** Run axe DevTools or Lighthouse accessibility on the homepage; or `document.querySelector('main')` → `null`.
- **Expected Result:** All primary content wrapped in exactly one `<main>`; a skip link as the first focusable element.
- **Actual Result:** Assistive-technology users must arrow through the entire navigation and every section linearly; rotor/landmark navigation has nothing to jump to.
- **Business Impact:** Visit Health sells to enterprise HR — buyers who increasingly run accessibility conformance checks on vendors (WCAG 2.1 AA is the reference standard under India's RPwD Act guidelines and in most enterprise procurement). This is a two-line fix that removes a headline audit failure.
- **Why Basic Testing Misses This:** The page is visually complete; landmark structure only exists for the accessibility tree, which manual sighted QA never touches.
- **Suggested Fix:**

  ```tsx
  // app/(frontend)/layout.tsx
  <body>
    <a href="#content" className="skip-link">Skip to main content</a>
    <Header />
    <main id="content">{children}</main>
    <Footer />
  </body>
  ```

  ```css
  .skip-link { position: absolute; left: -9999px; }
  .skip-link:focus { left: 16px; top: 16px; z-index: 1000; }
  ```
- **Regression Test Strategy:** `tests/accessibility.spec.ts` asserts `main, [role="main"]` count === 1 and runs axe WCAG 2.1 A/AA with zero serious/critical violations. Both fail today.

---

### BUG-013 WCAG AA contrast failures: testimonial text at 2.58:1, news-card body at 3.66:1
- **Severity:** High
- **Category:** Accessibility
- **Affected URL:** https://getvisitapp.com/
- **Environment:** Chrome 150 / Windows 10 / Desktop (1440x900)
- **Evidence:** Lighthouse/axe `color-contrast` score 0, with measured pairs:
  - Testimonial block (`…common_testimonial-card__lp8Iw > p.common_quote__WK0tX`, plus `common_author-name…` and `common_author-title…`): **foreground `#9284d2` on background `#4d35b5` = 2.58:1** at 14–16 px normal/bold — required 4.5:1.
  - News slider (five instances of `home_news-card-content___XItU > p`): **foreground `#7886a1` on `#ffffff` = 3.66:1** at 14 px — required 4.5:1.
- **Steps to Reproduce:** Run axe on the homepage; or sample the testimonial quote color/background in DevTools and compute the ratio.
- **Expected Result:** ≥ 4.5:1 for normal text (WCAG 2.1 AA, SC 1.4.3).
- **Actual Result:** The customer-proof sections — testimonials and press — are the least readable text on the page, failing AA by a wide margin (2.58 is below even the AA large-text bar of 3:1).
- **Business Impact:** Low-vision users, high-glare mobile usage, and enterprise accessibility procurement checks all hit these exact elements; testimonials are conversion copy, and unreadable conversion copy is self-defeating.
- **Why Basic Testing Misses This:** Purple-on-purple looks "on-brand" to a sighted reviewer on a calibrated office monitor; contrast math is not a judgment call the eye performs reliably. Automated contrast computation is deterministic.
- **Suggested Fix:** (replacement values verified against WCAG relative-luminance math)

  ```css
  :root {
    /* was #9284d2 on #4d35b5 → 2.58:1 */
    --testimonial-quote:  #eae5fb;  /* 6.86:1 on #4d35b5 — AA + AAA-large */
    --testimonial-author: #ffffff;  /* 8.43:1 on #4d35b5 */
    /* was #7886a1 on #ffffff → 3.66:1 */
    --news-card-body:     #556279;  /* 6.16:1 on #ffffff */
  }
  .common_quote__WK0tX, .common_author-title__1EpE1 { color: var(--testimonial-quote); }
  .common_author-name__rpBi9 { color: var(--testimonial-author); }
  .home_news-card-content___XItU p { color: var(--news-card-body); }
  ```

  Encode these as design tokens so future palette changes are contrast-checked at the token layer, not per-component.
- **Regression Test Strategy:** `tests/accessibility.spec.ts` (axe `wcag2aa`, serious/critical = 0) plus Lighthouse CI `color-contrast: error`. Fails today on all listed nodes.

---

### BUG-014 Client logos distorted (forced 2.13 aspect box over 1.14–1.78 natural ratios) and unsized
- **Severity:** Low
- **Category:** DOM Structure / Visual
- **Affected URL:** https://getvisitapp.com/ (section `#clients` logo rail)
- **Environment:** Chrome 150 / Windows 10 / Desktop (1440x900)
- **Evidence:** Lighthouse `image-aspect-ratio` score 0 — e.g. `Michelin-logo-removebg-preview.png` displayed **100×47 (ratio 2.13)** vs natural **666×375 (1.78)**; `image 103476.png` displayed 2.13 vs natural **129×113 (1.14)**. `unsized-images` score 0.5 — logo `<img>` elements (e.g. `Chegg-Logo.jpg` under `.common_client-card__3kcf_`) carry no `width`/`height` attributes.
- **Steps to Reproduce:** Inspect any logo in the client marquee; compare `naturalWidth/naturalHeight` to the rendered box; note stretched marks.
- **Expected Result:** Intrinsic `width`/`height` on every `<img>` (layout reservation, CLS insurance) and `object-fit: contain` so partner brand marks render undistorted.
- **Actual Result:** Partner logos — trademarks of Michelin, 3M, Pfizer, Wipro et al. — are squeezed into a fixed box, visibly distorting some of them; the unsized images depend on late CSS for layout.
- **Business Impact:** Brand-guideline violations of *customers'* logos on the social-proof rail; enterprise partners notice their own mark being stretched. CLS is currently saved only by CSS timing luck, not by markup guarantees.
- **Why Basic Testing Misses This:** Logos scroll past in an auto-marquee; mild distortion at 47 px reads as "small", not "wrong". Ratio math against `naturalWidth/naturalHeight` flags it exactly.
- **Suggested Fix:**

  ```tsx
  <Image src={client.logo.url} alt={client.name}
         width={150} height={70} sizes="150px"
         style={{ objectFit: 'contain', width: '100%', height: 'auto' }} />
  ```
- **Regression Test Strategy:** `tests/visual.image-integrity.spec.ts` — for each unique logo: `width`/`height` attributes present, `naturalWidth > 0`, and |natural ratio − rendered ratio| ≤ 0.1 unless `object-fit: contain|scale-down`. Fails today.

---

### BUG-015 The only "Book a Demo" path exits to a third-party domain with zero analytics continuity — the conversion funnel is unmeasurable
- **Severity:** Medium
- **Category:** Functional (business-critical instrumentation)
- **Affected URL:** https://getvisitapp.com/ → https://in.bigin.online/org60034621522/forms/contact-us
- **Environment:** Chrome 150 / Windows 10 / Desktop (1440x900)
- **Evidence:**
  - Server HTML: the hero CTA is `<a href="https://in.bigin.online/org60034621522/forms/contact-us" class="common_btn-large__WOPYV"><span>Book a Demo</span></a>` — a bare cross-domain link, no `utm_*`, no click instrumentation attributes.
  - `in_bigin_online.har` (the destination, captured): **4 requests total** — the form HTML (200, gzip, 470 ms onLoad), a logo servlet, the Bigin logo SVG, and one form script. **Zero requests to `googletagmanager.com` / `google-analytics.com` / any Visit Health analytics endpoint.** The homepage runs GA4 + GTM (`G-LHZC5ECQ9B`, `GTM-W8VNCV88`); the demo form runs none of it.
  - Consequence, provable from the two HARs jointly: the moment a prospect clicks the primary CTA, Visit Health's analytics loses them — demo-form views, abandonment, and completions are invisible to GA4; paid-channel ROAS on the single most important event cannot be attributed.
- **Steps to Reproduce:** Click "Book a Demo"; observe full navigation to `in.bigin.online`; open DevTools on the form page — no GA/GTM traffic.
- **Expected Result:** Either the form embedded on-domain (`getvisitapp.com/contact`) inside the existing GA4 scope, or a decorated outbound link (`utm_*` + GA4 outbound event) with completion fed back via Zoho→GA4 server-side.
- **Actual Result:** Untracked hard hand-off of the highest-intent traffic to `in.bigin.online`, with the accompanying trust cost of the URL bar leaving the brand domain at the moment of commitment. (The form page itself is fast and functional — 470 ms — this is an instrumentation/architecture gap, not a Bigin defect.)
- **Business Impact:** Every optimization in this report is ultimately judged by demo conversions, and demo conversions are currently not measured end-to-end. This bug caps the value of all marketing spend analytics.
- **Why Basic Testing Misses This:** The click "works" — page loads, form submits. The defect is the *absence* of requests on a different origin, discoverable only by capturing and diffing the network ledgers of both sides of the funnel, which is precisely what the two HARs enable.
- **Suggested Fix:**

  Immediate (no infra): decorate + event the outbound click —

  ```tsx
  const DEMO_URL = new URL('https://in.bigin.online/org60034621522/forms/contact-us');
  DEMO_URL.search = new URLSearchParams({
    utm_source: 'website', utm_medium: 'hero_cta', utm_campaign: 'book_demo',
  }).toString();

  <a href={DEMO_URL.toString()}
     onClick={() => window.gtag?.('event', 'demo_cta_click', { location: 'hero' })}>
    <span>Book a Demo</span>
  </a>
  ```

  Complete: host the form on-domain and close the loop server-side —

  ```tsx
  // app/(frontend)/contact/page.tsx — keep the user (and GA4 session) on getvisitapp.com
  <iframe src="https://in.bigin.online/org60034621522/forms/contact-us"
          title="Book a demo" loading="lazy" style={{ width: '100%', minHeight: 720 }} />
  ```

  plus a Zoho Bigin webhook → GA4 Measurement Protocol (`generate_lead`) so completions land in the same property regardless of where the form renders.
- **Regression Test Strategy:** `tests/funnel.demo-cta.spec.ts` — (1) CTA visible and its `href` returns 200 (funnel-alive smoke, passes today); (2) `href` is same-origin **or** carries `utm_*` (attribution contract, fails today until fixed).

---

### BUG-016 "Book a Demo" form accepts a 1-digit or 40-digit phone number and a demo date 23 years in the past
- **Severity:** Medium
- **Category:** Functional / Data Quality
- **Affected URL:** https://in.bigin.online/org60034621522/forms/contact-us (primary CTA target from https://getvisitapp.com/)
- **Environment:** Chrome (desktop) / Windows / 1366×768 — verified manually 2026-07-28, ~12:35 IST
- **Evidence:** Screenshots + screen recording retained. Two boundary submissions, both accepted with the success screen "Thanks for submitting the form.": ① Contact Number = `1` (single digit) with demo date `11-11-2003 01:00 AM` (23 years in the past); ② Contact Number = a ~40-digit string of 2s with demo date `22-02-2003`. No client-side validation message, no server-side rejection in either case — the phone field enforces neither minimum nor maximum length, and the date field accepts any past value. (Fields display required-field markers, but no format, length, or range constraints are enforced.)
- **Steps to Reproduce:**
  1. On https://getvisitapp.com/, click "Book a Demo".
  2. Enter `1` (or any 40-digit string) as Contact Number and pick any past date (e.g., 11-11-2003).
  3. Submit.
- **Expected Result:** Phone rejected unless it matches a valid pattern (e.g., 10-digit Indian mobile / E.164); date picker constrained to today-or-future (`min` attribute) with server-side range validation as backstop.
- **Actual Result:** Both values accepted; a CRM lead is created with an uncallable phone number and an unserviceable demo slot dated 2003.
- **Business Impact:** This is the top of the sales funnel. Garbage leads waste SDR follow-up time, poison pipeline data quality, and can break downstream automation (reminder/scheduling logic pointed at a past datetime). Combined with BUG-015, the funnel is simultaneously unmeasured *and* unvalidated.
- **Why Basic Testing Misses This:** The happy path works perfectly — testers who enter their real phone number and a sensible date see nothing wrong. Only deliberate boundary-value testing (minimum/maximum-length input, past dates) exposes it.
- **Suggested Fix:** Configure field validation in the Zoho Bigin form builder (phone pattern + date minimum) if available; the robust fix is the BUG-015 recommendation — host the form on-domain where validation is owned:

  ```tsx
  <input type="tel" required pattern="[6-9][0-9]{9}" maxLength={10}
         title="Enter a valid 10-digit mobile number" />
  <input type="date" required min={new Date().toISOString().split('T')[0]} />
  ```

  plus server-side validation on the intake webhook, so the CRM never receives an invalid record regardless of client behavior.
- **Regression Test Strategy:** Manual boundary-value checklist for the third-party form (single-digit phone, 40-digit phone, past date, empty submit). If the form moves on-domain per BUG-015, add a Playwright spec asserting the submit button is blocked and validation messages render for each boundary case.

*Note: found via manual exploratory testing on 2026-07-28 — this closes item 1 of the "Not Verified" list below, which the artifact-only audit could not confirm.*


---

## 3. Explicitly Not Verified (per audit guardrails)

These require state or access beyond the provided client artifacts and are deliberately **not** claimed as bugs:

1. **Bigin form submission behavior** — *partially verified manually on 2026-07-28*: submission succeeds and input validation is absent at both boundaries (see BUG-016). CRM-side record handling remains unverified.
2. **GA4 property configuration** (cross-domain linker settings, conversion definitions) — server/console-side; only the *client evidence of absence* on the Bigin page is confirmed (BUG-015).
3. **Whether any dependency genuinely requires `'unsafe-eval'`** — needs a source/bundle pass before enforcing the strict CSP (BUG-004 fix ships Report-Only first for this reason).
4. **Widget post-interaction behavior** (chat flows, data handled after the bubble is clicked) — only load-time delivery and load-time telemetry were captured.
5. **Field (RUM/CrUX) Core Web Vitals and mobile behavior** — artifacts are desktop lab data; mobile is Part 2/3 territory.
6. **Authenticated application areas** — out of Part 1 scope by definition.

---

## 4. Executive Severity Summary

| ID | Title (short) | Severity | Category | Root Cause |
|---|---|---|---|---|
| BUG-001 | LCP 5.2 s — hero image chain | **Critical** | Performance | LCP visual is a CSS-background PNG (355 KB, priority Low, undiscoverable) painted after client hydration |
| BUG-002 | `youtube.com/embed/0` broken player | High | Functional | Falsy CMS `videoId` interpolated into iframe URL, server-rendered; no validation at source or sink |
| BUG-003 | ~8.4 MB eager YouTube + 15 3P cookies | High | Performance/Privacy | Direct double iframe embeds instead of click-to-play facade; ad-tech cookies pre-consent |
| BUG-004 | CSP neutralized; COOP/Permissions-Policy absent | High | Security | `unsafe-inline`+`unsafe-eval` in script-src, wildcard `https:` sinks; missing isolation headers |
| BUG-005 | API: dup fetches ×308s ×no gzip ×no cache | High | Performance | Client-side fetching of static CMS content; non-canonical URLs; nginx not compressing JSON; no cache policy |
| BUG-006 | 43 S3 objects: no Cache-Control, 2560 px PNG logos | High | Performance | Raw S3 origin, no CDN, no upload-time resize/format pipeline; `next/image` bypassed (0 optimizer hits) |
| BUG-013 | Contrast 2.58:1 / 3.66:1 on proof sections | High | Accessibility | Brand palette applied without token-level contrast validation |
| BUG-007 | Widget: 536 KB uncompressed, uncacheable, 60 % unused | Medium | Performance | Bare Cloud Run static serving; monolithic UMD bundle booted pre-intent |
| BUG-008 | Whole origin on HTTP/1.1 | Medium | Performance | nginx 1.18 without `http2` on the TLS listener |
| BUG-009 | 13 image preloads incl. footer icons; 1 never used | Medium | Performance/DOM | `priority`/preload applied indiscriminately; schema-image preloaded despite never rendering |
| BUG-012 | No `<main>` landmark | Medium | Accessibility | Layout composed of bare sections; no landmark structure |
| BUG-015 | Demo funnel exits domain untracked | Medium | Functional | Primary CTA hard-links to Bigin with no UTM/event/embed strategy |
| BUG-010 | Dead preconnect to `cms.getvisitapp.net` | Low | Performance/DOM | Fossil hint from a retired architecture |
| BUG-011 | Duplicate client-side `<meta charset>`; none server-side | Low | DOM Structure | Two head-management code paths; charset absent from SSR payload |
| BUG-014 | Distorted, unsized client logos | Low | DOM/Visual | Fixed 100×47 box without `object-fit: contain`; missing intrinsic dimensions |
| BUG-016 | Demo form accepts 1-digit/40-digit phone, past dates | Medium | Functional/Data Quality | No client- or server-side validation on the Bigin contact form |

**Totals:** 0 Blocker · 1 Critical · 6 High · 6 Medium · 3 Low — 16 documented bugs (BUG-016 added via manual boundary-value verification on 2026-07-28). No Blocker is assigned: the site loads and core journeys complete; severity above reflects impact, not drama.

---

## 5. Top 5 Highest-Risk Architectural Issues (ranked by conversion & Core Web Vitals impact)

**1. The LCP pipeline is architecturally inverted (BUG-001 + the `lpHero` half of BUG-005).**
The most important pixel on the page is a CSS-background PNG that the browser can't see until a render-blocking stylesheet parses, fetched at *Low* priority, whose surrounding content hydrates behind a client-side CMS call — while 13 preloads warm up footer icons (BUG-009). This single chain is the difference between the 0.7 s FCP and the 5.2 s LCP, and it sits directly on every paid-traffic landing. Fix cluster: server-render hero data (RSC/ISR), `next/image` with `priority`/`fetchPriority="high"`, AVIF, preload discipline. Expected outcome: LCP into the ≤ 2.5 s "good" band, which is the highest-leverage conversion change available anywhere in this report.

**2. Static-content delivery has no edge discipline (BUG-006 + BUG-007 + BUG-008).**
CMS media ships from raw regional S3 with no cache headers in decade-old formats at print resolution; the company's own widget ships 536 KB uncompressed and uncacheable from bare Cloud Run; and the origin itself speaks HTTP/1.1. Individually each is a config fix; together they describe a system with no CDN/caching architecture, meaning every performance win elsewhere leaks back out on repeat visits. One decision — versioned assets behind a CDN with `immutable` + Brotli + h2 — retires all three permanently.

**3. Third-party embed strategy loads everything before intent (BUG-003 + BUG-002 + the widget boot in BUG-007).**
Two-thirds of the page's decoded weight (~8.4 MB) is YouTube/Google runtime for videos nobody has pressed play on — one of which *cannot* play (`/embed/0`) — plus 15 ad-tech cookies pre-consent and a pre-intent chat-widget boot with a persistent cross-session `visitor_id`. This is simultaneously the page's biggest byte bill and its biggest privacy exposure (DPDP Act 2023). The facade pattern + consent gating converts it to ~25 KB of thumbnails until intent exists.

**4. Client-side data fetching for content that is effectively static (BUG-005).**
Logos, testimonials, hero copy and news change on editorial timescales, yet each view triggers 10 browser↔origin round trips (duplicates + redirects), uncompressed and uncacheable, and drags the LCP with it. Moving reads into Server Components with ISR (`revalidate: 300`) deletes this entire request class, cuts Payload/DB load, and is the enabling move for issue #1.

**5. Security headers exist as decoration, not defense (BUG-004).**
A CSP that whitelists `unsafe-inline`+`unsafe-eval` and wildcards `https:` for `connect-src`/`frame-src` provides near-zero XSS containment for a healthcare-adjacent brand handling enterprise leads, with COOP/Permissions-Policy absent and stack fingerprints (`nginx/1.18.0`, `X-Powered-By: Next.js, Payload`) broadcast. Risk is asymmetric: one injected script via any allowed vector inherits full page trust. The nonce + `strict-dynamic` migration (Report-Only → enforce) is standard, low-regret work.


---

## 6. Production-Ready Playwright (TypeScript) Regression Suite

**Design intent.** These 27 tests are the *acceptance criteria* for BUG-001…BUG-015 and the permanent regression net once fixes land. Two deliberate choices:

1. **Assert causes, not just symptoms.** Raw metric assertions (e.g. "LCP < 2.5 s") are throttling-sensitive and flaky in shared CI. Each metric assertion here is therefore paired with the *deterministic invariants that produce it* — LCP-image discoverability in server HTML, request compression headers, redirect absence, preload usage, cookie-jar state. Those either hold or they don't, on any runner. The video embed is asserted at **two layers** (SSR payload and hydrated DOM) because the production baseline run proved the defect is masked by hydration — see the baseline-run section below.
2. **Two-layer CI.** Playwright runs the contract suite on every PR; a Lighthouse CI job (`lighthouserc.json`) enforces the throttled Core Web Vitals budgets nightly and on demand, so the 5.2 s → ≤ 2.5 s LCP goal is a hard gate, not a dashboard.

> On today's production build, the specs tied to open bugs **fail by design** — each failure message names the bug ID and the fix contract. The suite is green exactly when the report is resolved. Verified: `tsc --noEmit` clean; `playwright test --list` discovers all 27 tests; production baseline run recorded below.

**Layout**

```
visit-health-sdet-audit/
├─ package.json                      # scripts: test, typecheck, lhci
├─ playwright.config.ts              # Chrome desktop 1440x900 (mirrors audit env)
├─ tsconfig.json                     # strict TS (module/moduleResolution: nodenext)
├─ lighthouserc.json                 # throttled CWV budget gate (BUG-001 et al.)
├─ .github/workflows/sdet-audit.yml  # PR + nightly CI
├─ src/
│  ├─ budgets.ts                     # every threshold mapped to a bug ID
│  ├─ pages/BasePage.ts              # POM base: LCP observer armed pre-nav
│  ├─ pages/HomePage.ts              # POM: hero, CTA, embeds, preloads, hints
│  ├─ fixtures/audit.ts              # fixtures: NetworkRecorder + loaded HomePage
│  └─ utils/{network.ts, webVitals.ts}
└─ tests/                            # one spec file per bug cluster
   ├─ performance.lcp.spec.ts            BUG-001
   ├─ functional.video-embeds.spec.ts    BUG-002/003 (SSR + hydrated-DOM layers)
   ├─ security.headers.spec.ts           BUG-004
   ├─ network.api-efficiency.spec.ts     BUG-005
   ├─ network.caching.spec.ts            BUG-006/007
   ├─ network.protocol.spec.ts           BUG-008
   ├─ dom.resource-hints.spec.ts         BUG-009/010/011
   ├─ accessibility.spec.ts              BUG-012/013
   ├─ visual.image-integrity.spec.ts     BUG-014
   └─ funnel.demo-cta.spec.ts            BUG-015
```

**Run:** `npm ci && npx playwright install chromium && npm test` · staging: `BASE_URL=https://staging… npm test` · budgets: `npm run lhci`

### 6.1 Full source

#### `package.json`

```json
{
  "name": "visit-health-web-audit",
  "version": "1.0.0",
  "private": true,
  "description": "SDET regression suite for getvisitapp.com — encodes acceptance criteria for BUG-001..BUG-015 (Part 1 Web Audit)",
  "scripts": {
    "test": "playwright test",
    "test:headed": "playwright test --headed",
    "typecheck": "tsc --noEmit",
    "lhci": "lhci autorun"
  },
  "devDependencies": {
    "@axe-core/playwright": "^4.10.1",
    "@playwright/test": "^1.49.0",
    "@lhci/cli": "^0.14.0",
    "typescript": "^5.6.3"
  }
}
```

#### `playwright.config.ts`

```ts
import { defineConfig, devices } from '@playwright/test';

/**
 * Mirrors the audit capture environment: Chrome desktop, 1440x900.
 * BASE_URL is overridable so the same suite runs against staging in CI.
 */
export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI
    ? [['list'], ['html', { open: 'never' }], ['junit', { outputFile: 'results/junit.xml' }]]
    : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: process.env.BASE_URL ?? 'https://getvisitapp.com',
    viewport: { width: 1440, height: 900 },
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium-desktop',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
```

#### `tsconfig.json`

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "commonjs",
    "moduleResolution": "node",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "resolveJsonModule": true,
    "types": ["node"]
  },
  "include": ["src/**/*.ts", "tests/**/*.ts", "playwright.config.ts"]
}
```

#### `src/budgets.ts`

```ts
/**
 * Central performance & quality budgets.
 * Every constant maps to a bug in the Part 1 Web Audit report so a
 * failing assertion tells you exactly which regression re-appeared.
 */
export const BUDGETS = {
  /** BUG-001 — Lighthouse (simulated, desktop) measured 5.2 s. Unthrottled
   *  lab budget is stricter than "good" CWV (2.5 s) minus safety margin. */
  LCP_MS_UNTHROTTLED: 3_000,

  /** BUG-001 / BUG-006 — LCP image must be lean & modern. */
  LCP_IMAGE_MAX_BYTES: 200 * 1024,
  MODERN_IMAGE_TYPES: ['image/webp', 'image/avif', 'image/svg+xml'],

  /** BUG-005 — compressible payloads above this size must be encoded. */
  COMPRESSION_MIN_BYTES: 1_024,
  ACCEPTED_ENCODINGS: ['gzip', 'br', 'zstd'],

  /** BUG-006 / BUG-007 — minimum acceptable cache lifetime for static media. */
  STATIC_ASSET_MIN_MAX_AGE_S: 86_400,

  /** BUG-009 — image preloads are a scarce resource; spraying them
   *  deprioritises the LCP image. */
  MAX_IMAGE_PRELOADS: 4,

  /** BUG-013 — WCAG 2.1 AA normal-text contrast. */
  MIN_CONTRAST_RATIO: 4.5,
} as const;

export const HOSTS = {
  S3_MEDIA: 'visit-public.s3.ap-south-1.amazonaws.com',
  WIDGET: 'visithealth-widget-419472898266.asia-south1.run.app',
  YOUTUBE: ['youtube.com', 'ytimg.com', 'doubleclick.net', 'ggpht.com'],
} as const;
```

#### `src/utils/network.ts`

```ts
import type { Page, Response } from '@playwright/test';

export interface CapturedResponse {
  url: string;
  host: string;
  path: string;
  status: number;
  method: string;
  resourceType: string;
  fromServiceWorker: boolean;
  /** header names lower-cased */
  headers: Record<string, string>;
  bodyBytes: number | null;
}

/**
 * Records every response for a page load so tests can assert on the
 * *network contract* (status codes, caching, compression, duplication)
 * rather than on rendered pixels — the class of defect manual QA misses.
 */
export class NetworkRecorder {
  private readonly records: CapturedResponse[] = [];

  constructor(page: Page) {
    page.on('response', (response: Response) => {
      void this.capture(response);
    });
  }

  private async capture(response: Response): Promise<void> {
    const request = response.request();
    let bodyBytes: number | null = null;
    try {
      // Redirect/204 bodies are not retrievable; that's fine for our checks.
      const body = await response.body();
      bodyBytes = body.byteLength;
    } catch {
      bodyBytes = null;
    }
    const u = new URL(response.url());
    this.records.push({
      url: response.url(),
      host: u.host,
      path: u.pathname,
      status: response.status(),
      method: request.method(),
      resourceType: request.resourceType(),
      fromServiceWorker: response.fromServiceWorker(),
      headers: Object.fromEntries(
        Object.entries(await response.allHeaders()).map(([k, v]) => [k.toLowerCase(), v]),
      ),
      bodyBytes,
    });
  }

  all(): readonly CapturedResponse[] {
    return this.records;
  }

  byHost(hostFragment: string): CapturedResponse[] {
    return this.records.filter((r) => r.host.includes(hostFragment));
  }

  byPathPrefix(prefix: string): CapturedResponse[] {
    return this.records.filter((r) => r.path.startsWith(prefix));
  }

  withStatus(status: number): CapturedResponse[] {
    return this.records.filter((r) => r.status === status);
  }

  contactedHosts(): Set<string> {
    return new Set(this.records.map((r) => r.host));
  }

  /** GET URLs requested more than once in a single page load (BUG-005). */
  duplicateGets(pathPrefix = '/api/'): Map<string, number> {
    const counts = new Map<string, number>();
    for (const r of this.records) {
      if (r.method !== 'GET' || !r.path.startsWith(pathPrefix)) continue;
      counts.set(r.url, (counts.get(r.url) ?? 0) + 1);
    }
    return new Map([...counts].filter(([, n]) => n > 1));
  }
}

export function maxAgeSeconds(cacheControl: string | undefined): number {
  if (!cacheControl) return 0;
  const m = /(?:^|,)\s*(?:s-)?max-age\s*=\s*(\d+)/i.exec(cacheControl);
  return m?.[1] ? Number(m[1]) : 0;
}
```

#### `src/utils/webVitals.ts`

```ts
import type { Page } from '@playwright/test';

declare global {
  interface Window {
    __lcp?: { value: number; url: string | null; element: string | null };
  }
}

/**
 * Must be registered with page.addInitScript() BEFORE navigation so the
 * buffered PerformanceObserver catches the very first LCP candidates.
 */
export const LCP_OBSERVER_SNIPPET = `
  window.__lcp = { value: 0, url: null, element: null };
  new PerformanceObserver((list) => {
    const entries = list.getEntries();
    const last = entries[entries.length - 1];
    if (!last) return;
    window.__lcp = {
      value: last.startTime,
      url: last.url || null,
      element: last.element ? last.element.tagName + (last.element.id ? '#' + last.element.id : '') : null,
    };
  }).observe({ type: 'largest-contentful-paint', buffered: true });
`;

export interface LcpResult {
  value: number;
  url: string | null;
  element: string | null;
}

/** Read the final LCP after the page has settled. */
export async function readLcp(page: Page): Promise<LcpResult> {
  // Give late LCP candidates (hydration-injected content) time to land —
  // this is exactly the failure mode of BUG-001.
  await page.waitForTimeout(1_500);
  const lcp = await page.evaluate(() => window.__lcp ?? { value: 0, url: null, element: null });
  return lcp;
}

/** ALPN protocol negotiated for the main document (BUG-008). */
export async function documentProtocol(page: Page): Promise<string> {
  return page.evaluate(() => {
    const [nav] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    return nav?.nextHopProtocol ?? 'unknown';
  });
}

/** ALPN protocols for same-origin static assets (BUG-008). */
export async function staticAssetProtocols(page: Page): Promise<Array<{ name: string; protocol: string }>> {
  return page.evaluate(() =>
    (performance.getEntriesByType('resource') as PerformanceResourceTiming[])
      .filter((e) => e.name.includes('/_next/static/'))
      .slice(0, 10)
      .map((e) => ({ name: e.name, protocol: e.nextHopProtocol })),
  );
}
```

#### `src/pages/BasePage.ts`

```ts
import type { Page } from '@playwright/test';
import { LCP_OBSERVER_SNIPPET } from '../utils/webVitals';

export abstract class BasePage {
  constructor(protected readonly page: Page) {}

  abstract readonly path: string;

  /** Navigate with the LCP observer pre-armed, then let the network settle. */
  async open(): Promise<void> {
    await this.page.addInitScript(LCP_OBSERVER_SNIPPET);
    await this.page.goto(this.path, { waitUntil: 'load' });
    await this.page
      .waitForLoadState('networkidle', { timeout: 15_000 })
      .catch(() => {
        /* Third-party beacons can keep the network busy; 'load' already fired. */
      });
  }

  async rawHtml(): Promise<string> {
    const response = await this.page.request.get(this.path);
    return response.text();
  }
}
```

#### `src/pages/HomePage.ts`

```ts
import type { Locator, Page } from '@playwright/test';
import { BasePage } from './BasePage';

export class HomePage extends BasePage {
  readonly path = '/';

  readonly hero: Locator;
  readonly heroHeading: Locator;
  readonly bookDemoCta: Locator;
  readonly videoIframes: Locator;
  readonly clientLogos: Locator;
  readonly imagePreloads: Locator;
  readonly charsetMetas: Locator;

  constructor(page: Page) {
    super(page);
    this.hero = page.locator('section#hero');
    this.heroHeading = this.hero.getByRole('heading', { level: 1 });
    this.bookDemoCta = page.getByRole('link', { name: /book a demo/i }).first();
    this.videoIframes = page.locator('iframe[src*="youtube"]');
    this.clientLogos = page.locator('section#clients .common_client-card__3kcf_ img');
    this.imagePreloads = page.locator('link[rel="preload"][as="image"]');
    this.charsetMetas = page.locator('meta[charset]');
  }

  /** Resolve the hero's rendered visual source: <img> inside it, else CSS background. */
  async heroImageUrl(): Promise<string | null> {
    return this.hero.evaluate((section) => {
      const img = section.querySelector('img');
      if (img?.currentSrc) return img.currentSrc;
      const bg = getComputedStyle(section).backgroundImage;
      const m = /url\("?([^")]+)"?\)/.exec(bg);
      return m?.[1] ? new URL(m[1], location.href).href : null;
    });
  }

  /** Preloaded image hrefs that are never painted (img src/srcset or any CSS background). */
  async unusedImagePreloads(): Promise<string[]> {
    return this.page.evaluate(() => {
      const preloads = Array.from(
        document.querySelectorAll<HTMLLinkElement>('link[rel="preload"][as="image"]'),
      ).map((l) => new URL(l.href, location.href).href);

      const used = new Set<string>();
      for (const img of Array.from(document.images)) {
        if (img.currentSrc) used.add(new URL(img.currentSrc, location.href).href);
        if (img.src) used.add(new URL(img.src, location.href).href);
      }
      for (const el of Array.from(document.querySelectorAll<HTMLElement>('*'))) {
        const bg = getComputedStyle(el).backgroundImage;
        if (!bg || bg === 'none') continue;
        for (const m of bg.matchAll(/url\("?([^")]+)"?\)/g)) {
          if (m[1]) used.add(new URL(m[1], location.href).href);
        }
      }
      return preloads.filter((href) => !used.has(href));
    });
  }

  /** rel=preconnect / dns-prefetch hosts declared in the head. */
  async declaredHintHosts(): Promise<string[]> {
    return this.page.evaluate(() =>
      Array.from(
        document.querySelectorAll<HTMLLinkElement>('link[rel="preconnect"], link[rel="dns-prefetch"]'),
      ).map((l) => new URL(l.href).host),
    );
  }
}
```

#### `src/fixtures/audit.ts`

```ts
import { test as base } from '@playwright/test';
import { HomePage } from '../pages/HomePage';
import { NetworkRecorder } from '../utils/network';

interface AuditFixtures {
  recorder: NetworkRecorder;
  home: HomePage;
}

/**
 * `recorder` attaches before navigation; `home` is the fully loaded page.
 * Tests receive both, so every spec observes one identical, instrumented load.
 */
export const test = base.extend<AuditFixtures>({
  recorder: async ({ page }, use) => {
    await use(new NetworkRecorder(page));
  },
  home: async ({ page, recorder }, use) => {
    void recorder; // ordering: recorder must construct before open()
    const home = new HomePage(page);
    await home.open();
    await use(home);
  },
});

export { expect } from '@playwright/test';
```

#### `tests/performance.lcp.spec.ts`

```ts
import { test, expect } from '../src/fixtures/audit';
import { BUDGETS } from '../src/budgets';
import { readLcp } from '../src/utils/webVitals';

/**
 * BUG-001 — LCP 5.2 s (Lighthouse score 0.07).
 * Root cause chain proven in the audit: hero visual is a CSS background
 * (undiscoverable in initial HTML), fetched at priority "Low", as a 355 KB PNG,
 * painted only after client-side hydration (element render delay 1,533 ms).
 * These tests assert the *causes*, which are deterministic, plus an
 * unthrottled LCP ceiling as a smoke budget.
 */
test.describe('BUG-001: Largest Contentful Paint contract', () => {
  test('LCP stays under the unthrottled lab budget', async ({ home, page }) => {
    void home;
    const lcp = await readLcp(page);
    expect(lcp.value, `LCP element was <${lcp.element}> via ${lcp.url ?? 'text/CSS paint'}`)
      .toBeLessThan(BUDGETS.LCP_MS_UNTHROTTLED);
  });

  test('hero image is discoverable in the initial HTML (no CSS-chain discovery)', async ({ home }) => {
    const heroImage = await home.heroImageUrl();
    expect(heroImage, 'hero section must render an image source').not.toBeNull();

    const html = await home.rawHtml();
    const heroPath = new URL(heroImage as string).pathname;
    expect(
      html.includes(heroPath),
      `LCP image ${heroPath} must appear in the server HTML as <img>/<link rel=preload>, ` +
        'not be discovered only after a render-blocking CSS chunk is parsed',
    ).toBe(true);
  });

  test('hero image request is high priority and modern/lean', async ({ home, recorder }) => {
    const heroImage = await home.heroImageUrl();
    expect(heroImage).not.toBeNull();
    const heroPath = new URL(heroImage as string).pathname;

    const rec = recorder.all().find((r) => r.path === heroPath);
    expect(rec, `expected a network record for ${heroPath}`).toBeDefined();

    const contentType = rec?.headers['content-type'] ?? '';
    const isModern = BUDGETS.MODERN_IMAGE_TYPES.some((t) => contentType.startsWith(t));
    const isLean = (rec?.bodyBytes ?? Number.MAX_SAFE_INTEGER) <= BUDGETS.LCP_IMAGE_MAX_BYTES;
    expect(
      isModern || isLean,
      `LCP image is ${contentType} at ${rec?.bodyBytes ?? '?'} bytes — ` +
        `must be WebP/AVIF or <= ${BUDGETS.LCP_IMAGE_MAX_BYTES} bytes (was image/png @ 355 KB)`,
    ).toBe(true);
  });
});
```

#### `tests/functional.video-embeds.spec.ts`

```ts
import { test, expect } from '../src/fixtures/audit';
import { HOSTS } from '../src/budgets';

/** Valid YouTube video IDs are exactly 11 chars of [A-Za-z0-9_-]. */
const YT_ID = /\/embed\/([^/?#]+)/;
const VALID_YT_ID = /^[A-Za-z0-9_-]{11}$/;

/**
 * BUG-002 — the server-rendered page ships
 *   <iframe src="https://www.youtube.com/embed/0" title="Visit Health - Corporate Healthcare">
 * i.e. a falsy CMS video id coerced into the URL: a permanently broken player
 * that still downloads the full YouTube runtime.
 *
 * Live-run finding (2026-07-28): client-side hydration later patches the src to
 * a valid id, so a DOM-only assertion passes while the SSR payload still ships
 * /embed/0 — and every visitor downloads the broken player stack first (the HAR
 * shows BOTH /embed/0 and the valid embed fetched in one load). The defect must
 * therefore be asserted at two layers: the server HTML (where it lives) and the
 * hydrated DOM (where it hides).
 *
 * BUG-003 — two eager embeds pull ~8.5 MB from YouTube/DoubleClick and set
 * 15 third-party cookies before any user intent (Lighthouse third-party-cookies: 15).
 */
test.describe('BUG-002 / BUG-003: video embed integrity & cost', () => {
  test('server HTML ships no invalid YouTube embed (SSR contract)', async ({ home }) => {
    const html = await home.rawHtml();
    const ids = [...html.matchAll(/youtube(?:-nocookie)?\.com\/embed\/([^"/?#&\\]+)/g)].map(
      (m) => m[1] ?? '',
    );
    expect(ids.length, 'expected at least one embed reference in the server HTML').toBeGreaterThan(0);
    for (const id of ids) {
      expect(
        id,
        `server HTML contains /embed/${id} — a falsy CMS video id baked into the SSR payload; ` +
          'hydration later patches it, but every visitor still downloads the broken player first',
      ).toMatch(VALID_YT_ID);
    }
  });

  test('every YouTube iframe in the hydrated DOM has a structurally valid video id', async ({ home }) => {
    const count = await home.videoIframes.count();
    for (let i = 0; i < count; i++) {
      const src = (await home.videoIframes.nth(i).getAttribute('src')) ?? '';
      const id = YT_ID.exec(src)?.[1] ?? '';
      expect(id, `iframe #${i} src="${src}" — video id must not be 0/empty/placeholder`).toMatch(
        VALID_YT_ID,
      );
    }
  });

  test('no YouTube/DoubleClick traffic before user interaction (facade required)', async ({
    home,
    recorder,
  }) => {
    void home;
    const offenders = [...recorder.contactedHosts()].filter((h) =>
      HOSTS.YOUTUBE.some((yt) => h.endsWith(yt)),
    );
    expect(
      offenders,
      'Player must load via a click-to-play facade (e.g. lite-youtube-embed), not on page load',
    ).toEqual([]);
  });

  test('no third-party ad/video cookies before user interaction', async ({ home, context }) => {
    void home;
    const cookies = await context.cookies();
    const thirdParty = cookies.filter((c) =>
      HOSTS.YOUTUBE.some((yt) => c.domain.endsWith(yt)),
    );
    expect(
      thirdParty.map((c) => `${c.domain}${c.name}`),
      'Zero YouTube/DoubleClick cookies may be set by merely opening the homepage',
    ).toEqual([]);
  });
});
```

#### `tests/security.headers.spec.ts`

```ts
import { test, expect } from '@playwright/test';

/**
 * BUG-004 — the served CSP contains `'unsafe-inline' 'unsafe-eval'` in
 * script-src plus wildcard `https:` in connect-src/frame-src, and the response
 * carries no Cross-Origin-Opener-Policy or Permissions-Policy.
 * These assertions encode the hardened target state.
 */
test.describe('BUG-004: security response headers on /', () => {
  let headers: Record<string, string>;

  test.beforeAll(async ({ request }) => {
    const response = await request.get('/');
    // APIResponse.headers() already lower-cases header names.
    headers = response.headers();
  });

  test('CSP present and free of unsafe-eval', () => {
    const csp = headers['content-security-policy'] ?? '';
    expect(csp, 'CSP header must exist').not.toBe('');
    expect(csp).not.toContain("'unsafe-eval'");
  });

  test("CSP script-src uses nonces/strict-dynamic instead of bare 'unsafe-inline'", () => {
    const csp = headers['content-security-policy'] ?? '';
    const scriptSrc = csp
      .split(';')
      .map((d) => d.trim())
      .find((d) => d.startsWith('script-src')) ?? '';
    const hasUnsafeInline = scriptSrc.includes("'unsafe-inline'");
    const mitigated =
      scriptSrc.includes("'nonce-") || scriptSrc.includes("'strict-dynamic'") || scriptSrc.includes("'sha");
    expect(
      !hasUnsafeInline || mitigated,
      `script-src is "${scriptSrc}" — 'unsafe-inline' without nonce/hash/strict-dynamic nullifies XSS protection`,
    ).toBe(true);
  });

  test('cross-origin isolation and modern policy headers exist', () => {
    expect(headers['cross-origin-opener-policy'], 'COOP missing (Lighthouse best-practices)').toBe(
      'same-origin',
    );
    expect(headers['permissions-policy'], 'Permissions-Policy missing').toBeTruthy();
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['strict-transport-security'] ?? '').toContain('max-age=');
    expect(headers['referrer-policy']).toBeTruthy();
  });
});
```

#### `tests/network.api-efficiency.spec.ts`

```ts
import { test, expect } from '../src/fixtures/audit';
import { BUDGETS } from '../src/budgets';

/**
 * BUG-005 — one homepage load produced:
 *   • 6× HTTP 308 (trailing-slash) redirects on /api/clients, /api/testimonies,
 *     /api/lpHero, /api/news
 *   • /api/clients (66 KB) and /api/testimonies (24 KB) each fetched TWICE
 *   • every JSON response served with NO Content-Encoding and no cacheability
 * Net effect: ~204 KB of JSON re-transferred on every visit, even warm-cache.
 */
test.describe('BUG-005: first-party API network contract', () => {
  test('no 308 trailing-slash redirects on /api/*', async ({ home, recorder }) => {
    void home;
    const redirects = recorder
      .withStatus(308)
      .filter((r) => r.path.startsWith('/api/'))
      .map((r) => r.url);
    expect(redirects, 'fetch the canonical (trailing-slash) URL directly').toEqual([]);
  });

  test('JSON responses over 1 KB are compressed', async ({ home, recorder }) => {
    void home;
    const offenders = recorder
      .all()
      .filter(
        (r) =>
          r.status === 200 &&
          (r.headers['content-type'] ?? '').includes('application/json') &&
          (r.bodyBytes ?? 0) > BUDGETS.COMPRESSION_MIN_BYTES &&
          !(BUDGETS.ACCEPTED_ENCODINGS as readonly string[]).includes(r.headers['content-encoding'] ?? ''),
      )
      .map((r) => `${r.url} (${r.bodyBytes} B, encoding=${r.headers['content-encoding'] ?? 'none'})`);
    expect(offenders).toEqual([]);
  });

  test('no duplicate identical GETs to /api/* in one load', async ({ home, recorder }) => {
    void home;
    const dups = [...recorder.duplicateGets('/api/').entries()].map(([url, n]) => `${n}x ${url}`);
    expect(dups, 'deduplicate fetches (server components / SWR / react-query)').toEqual([]);
  });
});
```

#### `tests/network.caching.spec.ts`

```ts
import { test, expect } from '../src/fixtures/audit';
import { BUDGETS, HOSTS } from '../src/budgets';
import { maxAgeSeconds } from '../src/utils/network';

/**
 * BUG-006 — all 43 media objects on visit-public.s3.ap-south-1.amazonaws.com
 * are served with NO Cache-Control header (Lighthouse: 2,154 KiB wasted,
 * cacheLifetimeMs: 0 on every item).
 * BUG-007 — the 536 KB widget bundle from the Cloud Run origin has neither
 * Cache-Control nor Content-Encoding.
 */
test.describe('BUG-006 / BUG-007: static asset cache & encoding contract', () => {
  test('S3 media carries an explicit long-lived Cache-Control', async ({ home, recorder }) => {
    void home;
    const offenders = recorder
      .byHost(HOSTS.S3_MEDIA)
      .filter((r) => r.status === 200)
      .filter((r) => maxAgeSeconds(r.headers['cache-control']) < BUDGETS.STATIC_ASSET_MIN_MAX_AGE_S)
      .map((r) => `${r.path} (cache-control=${r.headers['cache-control'] ?? 'MISSING'})`);
    expect(offenders).toEqual([]);
  });

  test('widget bundle is cacheable and compressed', async ({ home, recorder }) => {
    void home;
    const assets = recorder
      .byHost(HOSTS.WIDGET)
      .filter((r) => r.status === 200 && /\.(cjs|js|css)$/.test(r.path));
    expect(assets.length, 'expected the widget loader/bundle/css to load').toBeGreaterThan(0);

    const problems: string[] = [];
    for (const a of assets) {
      if (maxAgeSeconds(a.headers['cache-control']) < 3_600) {
        problems.push(`${a.path}: cache-control=${a.headers['cache-control'] ?? 'MISSING'}`);
      }
      if (
        (a.bodyBytes ?? 0) > 10_240 &&
        !(BUDGETS.ACCEPTED_ENCODINGS as readonly string[]).includes(a.headers['content-encoding'] ?? '')
      ) {
        problems.push(`${a.path}: ${a.bodyBytes} B uncompressed`);
      }
    }
    expect(problems).toEqual([]);
  });

  test('regression guard: /_next/static stays immutable', async ({ home, recorder }) => {
    void home;
    const broken = recorder
      .byPathPrefix('/_next/static/')
      .filter((r) => r.status === 200 && !r.fromServiceWorker)
      .filter((r) => !(r.headers['cache-control'] ?? '').includes('immutable'))
      .map((r) => r.path);
    expect(broken).toEqual([]);
  });
});
```

#### `tests/network.protocol.spec.ts`

```ts
import { test, expect } from '../src/fixtures/audit';
import { documentProtocol, staticAssetProtocols } from '../src/utils/webVitals';

/**
 * BUG-008 — Lighthouse modern-http-insight lists the document and every
 * same-origin asset on http/1.1 (Server: nginx/1.18.0). With 53 same-origin
 * requests, HTTP/1.1's ~6-connection ceiling serialises the waterfall.
 */
test.describe('BUG-008: transport protocol', () => {
  test('document negotiates HTTP/2 or HTTP/3', async ({ home, page }) => {
    void home;
    const proto = await documentProtocol(page);
    expect(['h2', 'h3'], `document came over "${proto}"`).toContain(proto);
  });

  test('same-origin static assets negotiate HTTP/2 or HTTP/3', async ({ home, page }) => {
    void home;
    const assets = await staticAssetProtocols(page);
    const legacy = assets.filter((a) => !['h2', 'h3'].includes(a.protocol));
    expect(
      legacy.map((a) => `${a.protocol} ${a.name}`),
      'enable `listen 443 ssl http2;` on the nginx origin',
    ).toEqual([]);
  });
});
```

#### `tests/dom.resource-hints.spec.ts`

```ts
import { test, expect } from '../src/fixtures/audit';
import { BUDGETS } from '../src/budgets';

/**
 * BUG-009 — 13 <link rel="preload" as="image"> in the head, including footer
 * social icons and /images/Group-39444.png, which is referenced only inside
 * JSON-LD and never painted (Chrome: "preloaded ... but not used within a few
 * seconds from the window's load event", logged 3×).
 * BUG-010 — preconnect + dns-prefetch to cms.getvisitapp.net, a host that
 * receives zero requests in the entire HAR.
 * BUG-011 — the hydrated DOM contains two adjacent <meta charset="utf-8">
 * tags while the server HTML contains none.
 */
test.describe('BUG-009 / BUG-010 / BUG-011: head hygiene', () => {
  test('every as=image preload is actually painted', async ({ home }) => {
    const unused = await home.unusedImagePreloads();
    expect(unused, 'remove preloads for images the page never renders').toEqual([]);
  });

  test(`image preload count stays <= ${BUDGETS.MAX_IMAGE_PRELOADS}`, async ({ home }) => {
    const count = await home.imagePreloads.count();
    expect(
      count,
      'preload only LCP-critical imagery; footer icons/QR/app badges must not be preloaded',
    ).toBeLessThanOrEqual(BUDGETS.MAX_IMAGE_PRELOADS);
  });

  test('every declared preconnect/dns-prefetch host is contacted', async ({ home, recorder }) => {
    const declared = await home.declaredHintHosts();
    const contacted = recorder.contactedHosts();
    const dead = [...new Set(declared)].filter((h) => !contacted.has(h));
    expect(dead, 'drop connection hints for origins the page never uses').toEqual([]);
  });

  test('exactly one <meta charset>, declared in the first 1024 bytes', async ({ home }) => {
    await expect(home.charsetMetas).toHaveCount(1);
    const html = await home.rawHtml();
    const idx = html.toLowerCase().indexOf('<meta charset');
    expect(idx, 'charset must be present in server HTML').toBeGreaterThan(-1);
    expect(idx, 'charset must sit within the first 1024 bytes').toBeLessThan(1024);
  });
});
```

#### `tests/accessibility.spec.ts`

```ts
import AxeBuilder from '@axe-core/playwright';
import { test, expect } from '../src/fixtures/audit';

/**
 * BUG-012 — axe/Lighthouse: "Document does not have a main landmark".
 * BUG-013 — measured contrast failures:
 *   testimonial text  #9284d2 on #4d35b5  = 2.58:1
 *   news-card body    #7886a1 on #ffffff  = 3.66:1
 * (WCAG 2.1 AA requires 4.5:1 for normal text.)
 */
test.describe('BUG-012 / BUG-013: WCAG 2.1 AA', () => {
  test('page exposes exactly one main landmark', async ({ home, page }) => {
    void home;
    await expect(page.locator('main, [role="main"]')).toHaveCount(1);
  });

  test('no serious/critical axe violations (contrast, landmarks, names)', async ({ home, page }) => {
    void home;
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze();

    const seriousOrWorse = results.violations.filter((v) =>
      ['serious', 'critical'].includes(v.impact ?? ''),
    );
    const summary = seriousOrWorse.map(
      (v) => `${v.id} (${v.impact}) x${v.nodes.length} — e.g. ${v.nodes[0]?.target?.join(' ')}`,
    );
    expect(summary).toEqual([]);
  });
});
```

#### `tests/visual.image-integrity.spec.ts`

```ts
import { test, expect } from '../src/fixtures/audit';

/**
 * BUG-014 — client logos render at a fixed 100x47 box (ratio 2.13) while
 * natural ratios differ (Michelin 1.78, others 1.14) and carry no
 * width/height attributes (Lighthouse image-aspect-ratio: 0,
 * unsized-images: 0.5) — distorted brand marks + CLS risk.
 */
test.describe('BUG-014: client logo rendering integrity', () => {
  test('logos declare intrinsic size and are not distorted', async ({ home }) => {
    const issues = await home.clientLogos.evaluateAll((imgs) => {
      const problems: string[] = [];
      const seen = new Set<string>();
      for (const el of imgs as HTMLImageElement[]) {
        if (!el.currentSrc || seen.has(el.currentSrc)) continue;
        seen.add(el.currentSrc);
        const file = el.currentSrc.split('/').pop() ?? el.currentSrc;

        if (!el.getAttribute('width') || !el.getAttribute('height')) {
          problems.push(`${file}: missing width/height attributes`);
        }
        if (el.naturalWidth === 0) {
          problems.push(`${file}: failed to load (naturalWidth=0)`);
          continue;
        }
        const fit = getComputedStyle(el).objectFit;
        const preservesRatio = fit === 'contain' || fit === 'scale-down';
        const naturalRatio = el.naturalWidth / el.naturalHeight;
        const renderedRatio = el.clientWidth / Math.max(1, el.clientHeight);
        if (!preservesRatio && Math.abs(naturalRatio - renderedRatio) > 0.1) {
          problems.push(
            `${file}: distorted (natural ${naturalRatio.toFixed(2)} vs rendered ${renderedRatio.toFixed(2)}, object-fit=${fit})`,
          );
        }
      }
      return problems;
    });
    expect(issues).toEqual([]);
  });
});
```

#### `tests/funnel.demo-cta.spec.ts`

```ts
import { test, expect } from '../src/fixtures/audit';

/**
 * BUG-015 — the primary conversion CTA links straight to
 * https://in.bigin.online/org60034621522/forms/contact-us. The captured HAR of
 * that page shows 4 requests and zero calls to googletagmanager/google-analytics:
 * once a visitor clicks, GA4 loses the funnel. These tests pin the CTA's
 * availability and the attribution contract.
 */
test.describe('BUG-015: "Book a Demo" conversion path', () => {
  test('CTA is visible above the fold and resolves to a live form', async ({ home, page }) => {
    await expect(home.bookDemoCta).toBeVisible();
    const href = await home.bookDemoCta.getAttribute('href');
    expect(href).toBeTruthy();
    const probe = await page.request.get(href as string, { maxRedirects: 3 });
    expect(probe.status(), `demo form ${href} must be reachable`).toBe(200);
  });

  test('outbound CTA carries attribution parameters', async ({ home }) => {
    const href = (await home.bookDemoCta.getAttribute('href')) ?? '';
    const url = new URL(href, 'https://getvisitapp.com');
    const sameOrigin = url.host.endsWith('getvisitapp.com');
    const hasUtm = [...url.searchParams.keys()].some((k) => k.startsWith('utm_'));
    expect(
      sameOrigin || hasUtm,
      'either embed the form on-domain or tag the outbound link (utm_*) so the demo funnel is measurable',
    ).toBe(true);
  });
});
```

#### `lighthouserc.json`

```json
{
  "ci": {
    "collect": {
      "url": ["https://getvisitapp.com/"],
      "numberOfRuns": 3,
      "settings": { "preset": "desktop" }
    },
    "assert": {
      "assertions": {
        "largest-contentful-paint": ["error", { "maxNumericValue": 2500 }],
        "cumulative-layout-shift": ["error", { "maxNumericValue": 0.1 }],
        "total-blocking-time": ["error", { "maxNumericValue": 300 }],
        "color-contrast": "error",
        "landmark-one-main": "error",
        "image-aspect-ratio": "error",
        "unsized-images": "warn",
        "third-party-cookies": "warn",
        "categories:performance": ["error", { "minScore": 0.9 }],
        "categories:accessibility": ["error", { "minScore": 0.95 }],
        "categories:best-practices": ["error", { "minScore": 0.9 }]
      }
    },
    "upload": { "target": "temporary-public-storage" }
  }
}
```

#### `.github/workflows/sdet-audit.yml`

```yaml
name: sdet-audit-regression

on:
  pull_request:
  schedule:
    - cron: "30 2 * * *"   # nightly against production
  workflow_dispatch:

jobs:
  playwright:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: npm
      - run: npm ci
      - run: npx playwright install --with-deps chromium
      - name: Type-check
        run: npm run typecheck
      - name: Run audit regression suite
        run: npx playwright test
        env:
          BASE_URL: ${{ vars.AUDIT_BASE_URL || 'https://getvisitapp.com' }}
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: playwright-report
          path: playwright-report/

  lighthouse-budgets:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: npm
      - run: npm ci
      - name: Enforce Core Web Vitals budgets (BUG-001 gate)
        run: npm run lhci
```

---

## Appendix A — Evidence Extraction (reproducibility)

Every figure in this report regenerates from the raw artifacts with the following one-liners (Python 3 / jq), so a reviewer can re-derive any claim independently:

```bash
# 1. Status & redirect census from the HAR
jq '[.log.entries[].response.status] | group_by(.) | map({(.[0]|tostring): length}) | add' getvisitapp_com.har
jq -r '.log.entries[] | select(.response.status==308) | .request.url + "  ->  " + (.response.headers[] | select(.name=="Location").value)' getvisitapp_com.har

# 2. Cache-Control sweep for S3 media (expect: nothing found)
jq -r '.log.entries[] | select(.request.url | contains("visit-public.s3")) |
  [.request.url, ((.response.headers[] | select(.name|ascii_downcase=="cache-control") | .value) // "NO-CACHE-CONTROL")] | @tsv' getvisitapp_com.har

# 3. Uncompressed JSON over 10 KB
jq -r '.log.entries[] | select((.response.content.mimeType|contains("json")) and .response.content.size>10000 and
  ([.response.headers[].name|ascii_downcase]|index("content-encoding")|not)) | .request.url' getvisitapp_com.har

# 4. Lighthouse JSON is embedded in the HTML report:
python3 -c "import re,json;raw=open('getvisitapp_com-20260727T192214.html').read();
j=json.loads(raw[re.search(r'window.__LIGHTHOUSE_JSON__\s*=\s*',raw).end():raw.find(';</script>')]);
print({k:v['score'] for k,v in j['categories'].items()});
print(j['audits']['largest-contentful-paint']['numericValue'])"

# 5. Broken embed + charset in the server payload
jq -r '.log.entries[] | select(.request.url=="https://getvisitapp.com/") | .response.content.text' getvisitapp_com.har \
  | grep -oE 'youtube.com/embed/[^"?]+|<meta charset[^>]*>'

# 6. Prove the funnel analytics gap on the Bigin capture (expect: zero matches)
jq -r '.log.entries[].request.url' in_bigin_online.har | grep -cE 'googletagmanager|google-analytics' || echo 0
```

---

## Baseline run (production, 2026-07-28)

`27 tests · 4 passed · 23 failed · 53s` — the failures are **expected**: every
red test corresponds to an open bug (BUG-001 through BUG-015) and its failure
message names the bug ID and the fix contract. The suite is the definition of
done for this report; it turns green as fixes land.

Passing today: the "Book a Demo" funnel-alive smoke, the `/_next/static`
immutable regression guard, the unthrottled LCP lab budget, and the
hydrated-DOM video-id check.

**Live-run finding — BUG-002 is masked by hydration.** The hydrated-DOM
video-id test passes while its SSR counterpart fails: the server HTML still
ships `youtube.com/embed/0` (re-verified via view-source on 2026-07-28), and
client-side React patches the iframe to a valid video id after boot. Visually
the bug "self-heals", but every visitor downloads the broken player stack
first — which is also why the original HAR shows both `/embed/0` and the valid
embed fetched in a single page load. This is why the suite asserts the embed
at two layers (SSR payload and hydrated DOM); the green/red pair is the
evidence.

Live counts have drifted from the 2026-07-27 artifact baseline (e.g., 55
uncached S3 objects vs 43 in the HAR; the widget bundle grew to ~549 KB; the
YouTube cookie set changed). The contract-based assertions absorb this content
drift by design — thresholds and invariants, not pinned values.

**CI verification (GitHub Actions, post-outage re-run, 2026-07-28 ~12:32 IST):**
`27 tests · 3 passed · 24 failed · 6m55s`. Identical contract failures to the
local baseline, with one environment-driven difference: the *unthrottled LCP
lab budget* also fails from the CI runner — a US-datacenter vantage point adds
real network distance to the ap-south origin, so the lab smoke budget trips
there while passing locally. This is consistent with BUG-001, not a
contradiction of it. The Lighthouse CI budget gate now fails on genuine
assertions (category minScores, score-0 accessibility audits) with the median
Lighthouse report uploaded — replacing the NO_FCP environment crash of the
outage-window runs (#1–#3), whose logs are retained in the Actions history as
part of the availability-incident record.

---

## Availability incident observed during testing (2026-07-28)

During the assessment window, getvisitapp.com suffered a total outage of
roughly 8 hours, observed from two independent vantage points:

- **~04:16 IST** — CI run #2 (GitHub Actions, US datacenter): page navigation
  hung; Lighthouse reported NO_FCP after 2+ minutes of no paint.
- **04:28 IST** — consumer connection, India (Brave/Windows):
  `ERR_CONNECTION_TIMED_OUT` (screenshot retained).
- **10:50 IST** — iPhone Safari: **502 Bad Gateway** served by nginx — the web
  server had recovered but the application behind it had not. The bare 502
  page also exposes the `nginx/1.18.0 (Ubuntu)` fingerprint flagged in BUG-004.
- **12:13 IST** — site loading normally again.

Two vantage points failing simultaneously rules out a local network issue.
This is recorded as an **incident, not a numbered bug** — no reproduction
steps or root cause are provable from outside. It is, however, consistent
with Top-5 architectural issue #2: a single origin with no CDN means an
origin failure is a total blackout, static assets included. During the same
window, the companion iOS app's degraded behavior was captured live (see the
mobile section of the combined submission), turning the outage into a
cross-platform error-handling test. The scheduled CI run #3 (11:01 IST)
independently caught the outage — the nightly monitoring doing its job.

*End of Part 1 — Web Audit.*
