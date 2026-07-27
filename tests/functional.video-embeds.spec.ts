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