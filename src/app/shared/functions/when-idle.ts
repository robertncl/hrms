/** Resolves once the page and its fonts have loaded and the browser has nothing to do: for work that only saves time later. */
export async function whenIdle(): Promise<void> {
  if (document.readyState !== 'complete') {
    await new Promise((resolve) => window.addEventListener('load', resolve, { once: true }));
  }
  // Safari has no requestIdleCallback.
  await new Promise<unknown>((resolve) =>
    'requestIdleCallback' in window ? requestIdleCallback(resolve, { timeout: 2000 }) : setTimeout(resolve, 200),
  );
  // After the first render, which is what asks for the fonts. They share the connection with whatever comes next.
  await document.fonts.ready;
}

/** True when the browser asks for less data, or is on a connection where a guess would get in the way. */
export function shouldSaveData(): boolean {
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } };
  return !!connection?.saveData || !!connection?.effectiveType?.includes('2g');
}
