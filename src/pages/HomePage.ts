import type { Locator, Page } from '@playwright/test';
import { BasePage } from './BasePage';

export class HomePage extends BasePage {
  readonly path = '/';

  readonly hero: Locator;
  readonly heroHeading: Locator;
  readonly bookDemoCta: Locator;
  readonly videoIframes: Locator;
  readonly clientLogos: Locator;
  readonly imagePreloads: Locator;
  readonly charsetMetas: Locator;

  constructor(page: Page) {
    super(page);
    this.hero = page.locator('section#hero');
    this.heroHeading = this.hero.getByRole('heading', { level: 1 });
    this.bookDemoCta = page.getByRole('link', { name: /book a demo/i }).first();
    this.videoIframes = page.locator('iframe[src*="youtube"]');
    this.clientLogos = page.locator('section#clients .common_client-card__3kcf_ img');
    this.imagePreloads = page.locator('link[rel="preload"][as="image"]');
    this.charsetMetas = page.locator('meta[charset]');
  }

  /** Resolve the hero's rendered visual source: <img> inside it, else CSS background. */
  async heroImageUrl(): Promise<string | null> {
    return this.hero.evaluate((section) => {
      const img = section.querySelector('img');
      if (img?.currentSrc) return img.currentSrc;
      const bg = getComputedStyle(section).backgroundImage;
      const m = /url\("?([^")]+)"?\)/.exec(bg);
      return m?.[1] ? new URL(m[1], location.href).href : null;
    });
  }

  /** Preloaded image hrefs that are never painted (img src/srcset or any CSS background). */
  async unusedImagePreloads(): Promise<string[]> {
    return this.page.evaluate(() => {
      const preloads = Array.from(
        document.querySelectorAll<HTMLLinkElement>('link[rel="preload"][as="image"]'),
      ).map((l) => new URL(l.href, location.href).href);

      const used = new Set<string>();
      for (const img of Array.from(document.images)) {
        if (img.currentSrc) used.add(new URL(img.currentSrc, location.href).href);
        if (img.src) used.add(new URL(img.src, location.href).href);
      }
      for (const el of Array.from(document.querySelectorAll<HTMLElement>('*'))) {
        const bg = getComputedStyle(el).backgroundImage;
        if (!bg || bg === 'none') continue;
        for (const m of bg.matchAll(/url\("?([^")]+)"?\)/g)) {
          if (m[1]) used.add(new URL(m[1], location.href).href);
        }
      }
      return preloads.filter((href) => !used.has(href));
    });
  }

  /** rel=preconnect / dns-prefetch hosts declared in the head. */
  async declaredHintHosts(): Promise<string[]> {
    return this.page.evaluate(() =>
      Array.from(
        document.querySelectorAll<HTMLLinkElement>('link[rel="preconnect"], link[rel="dns-prefetch"]'),
      ).map((l) => new URL(l.href).host),
    );
  }
}