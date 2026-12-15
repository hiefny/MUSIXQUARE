export interface InitialTransferBudget {
  readonly entryScriptRawBytes: number;
  readonly entryScriptGzipBytes: number;
  readonly eagerJavaScriptGzipBytes: number;
  readonly eagerTotalRawBytes: number;
  readonly eagerTotalGzipBytes: number;
  readonly eagerFontBytes: number;
}

/**
 * Shared architectural limits for Vite's raw chunk warning and the complete
 * post-build initial-transfer graph guard.
 */
export const INITIAL_TRANSFER_BUDGET: Readonly<InitialTransferBudget> = Object.freeze({
  // Architectural ceilings, not growth targets. The guard reserves 5% of
  // every positive limit in addition to the working room below its ceiling.
  // The 2026-12-16 review of all localized pages raises the three aggregate
  // limits by 5% (nearest byte). Entry limits remain at the 2026-09-06
  // baseline; the protected 5% reserve is unchanged.
  // Further changes require measured review in initial-bundle-loading-policy.md;
  // the Chromium 79 floor and eager/deferred loading contracts still apply.
  entryScriptRawBytes: 1_677_500,
  entryScriptGzipBytes: 486_200,
  eagerJavaScriptGzipBytes: 543_312,
  eagerTotalRawBytes: 2_383_054,
  eagerTotalGzipBytes: 630_630,
  eagerFontBytes: 0,
});

export const INITIAL_TRANSFER_MINIMUM_HEADROOM_RATIO = 0.05;
