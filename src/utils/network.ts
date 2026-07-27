import type { Page, Response } from '@playwright/test';

export interface CapturedResponse {
  url: string;
  host: string;
  path: string;
  status: number;
  method: string;
  resourceType: string;
  fromServiceWorker: boolean;
  /** header names lower-cased */
  headers: Record<string, string>;
  bodyBytes: number | null;
}

/**
 * Records every response for a page load so tests can assert on the
 * *network contract* (status codes, caching, compression, duplication)
 * rather than on rendered pixels — the class of defect manual QA misses.
 */
export class NetworkRecorder {
  private readonly records: CapturedResponse[] = [];

  constructor(page: Page) {
    page.on('response', (response: Response) => {
      void this.capture(response);
    });
  }

  private async capture(response: Response): Promise<void> {
    const request = response.request();
    let bodyBytes: number | null = null;
    try {
      // Redirect/204 bodies are not retrievable; that's fine for our checks.
      const body = await response.body();
      bodyBytes = body.byteLength;
    } catch {
      bodyBytes = null;
    }
    const u = new URL(response.url());
    this.records.push({
      url: response.url(),
      host: u.host,
      path: u.pathname,
      status: response.status(),
      method: request.method(),
      resourceType: request.resourceType(),
      fromServiceWorker: response.fromServiceWorker(),
      headers: Object.fromEntries(
        Object.entries(await response.allHeaders()).map(([k, v]) => [k.toLowerCase(), v]),
      ),
      bodyBytes,
    });
  }

  all(): readonly CapturedResponse[] {
    return this.records;
  }

  byHost(hostFragment: string): CapturedResponse[] {
    return this.records.filter((r) => r.host.includes(hostFragment));
  }

  byPathPrefix(prefix: string): CapturedResponse[] {
    return this.records.filter((r) => r.path.startsWith(prefix));
  }

  withStatus(status: number): CapturedResponse[] {
    return this.records.filter((r) => r.status === status);
  }

  contactedHosts(): Set<string> {
    return new Set(this.records.map((r) => r.host));
  }

  /** GET URLs requested more than once in a single page load (BUG-005). */
  duplicateGets(pathPrefix = '/api/'): Map<string, number> {
    const counts = new Map<string, number>();
    for (const r of this.records) {
      if (r.method !== 'GET' || !r.path.startsWith(pathPrefix)) continue;
      counts.set(r.url, (counts.get(r.url) ?? 0) + 1);
    }
    return new Map([...counts].filter(([, n]) => n > 1));
  }
}

export function maxAgeSeconds(cacheControl: string | undefined): number {
  if (!cacheControl) return 0;
  const m = /(?:^|,)\s*(?:s-)?max-age\s*=\s*(\d+)/i.exec(cacheControl);
  return m?.[1] ? Number(m[1]) : 0;
}