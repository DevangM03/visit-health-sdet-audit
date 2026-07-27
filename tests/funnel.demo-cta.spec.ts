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