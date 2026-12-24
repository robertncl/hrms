/**
 * Runs `load` on the first call and hands its promise to every later one. A
 * failure isn't kept: the next call tries again, so one dropped connection
 * doesn't last until the page is reloaded.
 */
export function loadOnce<T>(load: () => Promise<T>): () => Promise<T> {
  let loading: Promise<T> | undefined;
  return () => (loading ??= load().catch((error: unknown) => {
    loading = undefined;
    throw error;
  }));
}
