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