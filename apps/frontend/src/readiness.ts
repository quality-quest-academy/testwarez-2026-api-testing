export type ApiName = 'products' | 'orders';
export type Readiness = Record<ApiName, 'waiting' | 'ready' | 'unavailable'>;

// Only safe readiness probes are repeated. This function never submits orders
// and stops completely after success/deadline; it is not an idle keep-alive.
export async function waitForApis(
  probe: (api: ApiName, signal: AbortSignal) => Promise<boolean>,
  onChange: (state: Readiness) => void,
  { timeoutMs = 120_000, intervalMs = 3_000 } = {},
): Promise<Readiness> {
  const state: Readiness = { products: 'waiting', orders: 'waiting' };
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), timeoutMs);
  try {
    onChange({ ...state });
    while (!deadline.signal.aborted) {
      await Promise.all((['products', 'orders'] as const).map(async (api) => {
        if (state[api] === 'ready') return;
        try {
          if (await probe(api, deadline.signal) && !deadline.signal.aborted) state[api] = 'ready';
        } catch { /* Transient wake-up, CORS, non-JSON or network failure. */ }
        onChange({ ...state });
      }));
      if (state.products === 'ready' && state.orders === 'ready' || deadline.signal.aborted) break;
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(pause);
          deadline.signal.removeEventListener('abort', done);
          resolve();
        };
        const pause = setTimeout(done, intervalMs);
        deadline.signal.addEventListener('abort', done, { once: true });
      });
    }
    for (const api of ['products', 'orders'] as const) {
      if (state[api] !== 'ready') state[api] = 'unavailable';
    }
    onChange({ ...state });
    return state;
  } finally { clearTimeout(timer); }
}
