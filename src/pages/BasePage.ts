import type { Page } from '@playwright/test';
import { LCP_OBSERVER_SNIPPET } from '../utils/webVitals';

export abstract class BasePage {
  constructor(protected readonly page: Page) {}

  abstract readonly path: string;

  /** Navigate with the LCP observer pre-armed, then let the network settle. */
  async open(): Promise<void> {
    await this.page.addInitScript(LCP_OBSERVER_SNIPPET);
    await this.page.goto(this.path, { waitUntil: 'load' });
    await this.page
      .waitForLoadState('networkidle', { timeout: 15_000 })
      .catch(() => {
        /* Third-party beacons can keep the network busy; 'load' already fired. */
      });
  }

  async rawHtml(): Promise<string> {
    const response = await this.page.request.get(this.path);
    return response.text();
  }
}