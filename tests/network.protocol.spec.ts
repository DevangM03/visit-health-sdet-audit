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