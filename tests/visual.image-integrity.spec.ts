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