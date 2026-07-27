import { test as base } from '@playwright/test';
import { HomePage } from '../pages/HomePage';
import { NetworkRecorder } from '../utils/network';

interface AuditFixtures {
  recorder: NetworkRecorder;
  home: HomePage;
}

/**
 * `recorder` attaches before navigation; `home` is the fully loaded page.
 * Tests receive both, so every spec observes one identical, instrumented load.
 */
export const test = base.extend<AuditFixtures>({
  recorder: async ({ page }, use) => {
    await use(new NetworkRecorder(page));
  },
  home: async ({ page, recorder }, use) => {
    void recorder; // ordering: recorder must construct before open()
    const home = new HomePage(page);
    await home.open();
    await use(home);
  },
});

export { expect } from '@playwright/test';