import { afterEach, expect, it, vi } from 'vitest';
import { waitForApis, type Readiness } from '../../apps/frontend/src/readiness.js';

afterEach(() => vi.useRealTimers());

it('waits for both APIs, repeats only the unavailable probe and stops after success', async () => {
  vi.useFakeTimers();
  const states: Readiness[] = [];
  let ordersProbes = 0;
  const probe = vi.fn(async (api: string) => api === 'products' || ++ordersProbes === 2);
  const result = waitForApis(probe, (state) => states.push(state));
  await vi.advanceTimersByTimeAsync(3000);

  expect(await result).toEqual({ products: 'ready', orders: 'ready' });
  expect(probe.mock.calls.map(([api]) => api)).toEqual(['products', 'orders', 'orders']);
  expect(states).toContainEqual({ products: 'ready', orders: 'waiting' });
  await vi.advanceTimersByTimeAsync(300_000);
  expect(probe).toHaveBeenCalledTimes(3); // No keep-alive traffic.
  expect(vi.getTimerCount()).toBe(0);
});

it('bounds waiting, reports which API failed and permits a fresh explicit attempt', async () => {
  vi.useFakeTimers();
  const probe = vi.fn(async (api: string) => {
    if (api === 'orders') throw new Error('Unusable response');
    return true;
  });
  const result = waitForApis(probe, () => {}, { timeoutMs: 10, intervalMs: 3 });
  await vi.advanceTimersByTimeAsync(10);
  expect(await result).toEqual({ products: 'ready', orders: 'unavailable' });
  const calls = probe.mock.calls.length;
  await vi.advanceTimersByTimeAsync(1000);
  expect(probe).toHaveBeenCalledTimes(calls);
  expect(await waitForApis(async () => true, () => {})).toEqual({ products: 'ready', orders: 'ready' });
});

it('aborts an in-flight readiness probe at the overall deadline', async () => {
  vi.useFakeTimers();
  const result = waitForApis((_api, signal) => new Promise<boolean>((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('Aborted')), { once: true });
  }), () => {}, { timeoutMs: 10 });
  await vi.advanceTimersByTimeAsync(10);
  expect(await result).toEqual({ products: 'unavailable', orders: 'unavailable' });
  expect(vi.getTimerCount()).toBe(0);
});
