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