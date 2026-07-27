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