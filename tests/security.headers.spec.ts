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