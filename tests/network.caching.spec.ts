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