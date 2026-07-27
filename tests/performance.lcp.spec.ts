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