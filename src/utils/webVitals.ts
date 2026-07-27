import type { Page } from '@playwright/test';

declare global {
  interface Window {
    __lcp?: { value: number; url: string | null; element: string | null };
  }
}

/**
 * Must be registered with page.addInitScript() BEFORE navigation so the
 * buffered PerformanceObserver catches the very first LCP candidates.
 */
export const LCP_OBSERVER_SNIPPET = `
  window.__lcp = { value: 0, url: null, element: null };
  new PerformanceObserver((list) => {
    const entries = list.getEntries();
    const last = entries[entries.length - 1];
    if (!last) return;
    window.__lcp = {
      value: last.startTime,
      url: last.url || null,
      element: last.element ? last.element.tagName + (last.element.id ? '#' + last.element.id : '') : null,
    };
  }).observe({ type: 'largest-contentful-paint', buffered: true });
`;

export interface LcpResult {
  value: number;
  url: string | null;
  element: string | null;
}

/** Read the final LCP after the page has settled. */
export async function readLcp(page: Page): Promise<LcpResult> {
  // Give late LCP candidates (hydration-injected content) time to land —
  // this is exactly the failure mode of BUG-001.
  await page.waitForTimeout(1_500);
  const lcp = await page.evaluate(() => window.__lcp ?? { value: 0, url: null, element: null });
  return lcp;
}

/** ALPN protocol negotiated for the main document (BUG-008). */
export async function documentProtocol(page: Page): Promise<string> {
  return page.evaluate(() => {
    const [nav] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    return nav?.nextHopProtocol ?? 'unknown';
  });
}

/** ALPN protocols for same-origin static assets (BUG-008). */
export async function staticAssetProtocols(page: Page): Promise<Array<{ name: string; protocol: string }>> {
  return page.evaluate(() =>
    (performance.getEntriesByType('resource') as PerformanceResourceTiming[])
      .filter((e) => e.name.includes('/_next/static/'))
      .slice(0, 10)
      .map((e) => ({ name: e.name, protocol: e.nextHopProtocol })),
  );
}