import type { BindingReport } from '@swipeline/binding-testkit'

export interface SsrFixtureState {
  /** Hydration returned without throwing. */
  hydrated: boolean
  /** The refill after hydration settled, so the deck is live. */
  settled: boolean
}

declare global {
  interface Window {
    /** Set by each fixture page; Playwright calls it to run the shared suite. */
    __swipelineConformance?: () => Promise<BindingReport>
    /** Set by the server-rendering page; Playwright waits on `settled`. */
    __swipelineSsr?: SsrFixtureState
  }
}
