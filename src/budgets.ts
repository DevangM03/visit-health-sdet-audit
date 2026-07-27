/**
 * Central performance & quality budgets.
 * Every constant maps to a bug in the Part 1 Web Audit report so a
 * failing assertion tells you exactly which regression re-appeared.
 */
export const BUDGETS = {
  /** BUG-001 — Lighthouse (simulated, desktop) measured 5.2 s. Unthrottled
   *  lab budget is stricter than "good" CWV (2.5 s) minus safety margin. */
  LCP_MS_UNTHROTTLED: 3_000,

  /** BUG-001 / BUG-006 — LCP image must be lean & modern. */
  LCP_IMAGE_MAX_BYTES: 200 * 1024,
  MODERN_IMAGE_TYPES: ['image/webp', 'image/avif', 'image/svg+xml'],

  /** BUG-005 — compressible payloads above this size must be encoded. */
  COMPRESSION_MIN_BYTES: 1_024,
  ACCEPTED_ENCODINGS: ['gzip', 'br', 'zstd'],

  /** BUG-006 / BUG-007 — minimum acceptable cache lifetime for static media. */
  STATIC_ASSET_MIN_MAX_AGE_S: 86_400,

  /** BUG-009 — image preloads are a scarce resource; spraying them
   *  deprioritises the LCP image. */
  MAX_IMAGE_PRELOADS: 4,

  /** BUG-013 — WCAG 2.1 AA normal-text contrast. */
  MIN_CONTRAST_RATIO: 4.5,
} as const;

export const HOSTS = {
  S3_MEDIA: 'visit-public.s3.ap-south-1.amazonaws.com',
  WIDGET: 'visithealth-widget-419472898266.asia-south1.run.app',
  YOUTUBE: ['youtube.com', 'ytimg.com', 'doubleclick.net', 'ggpht.com'],
} as const;