import { expect, test as base } from '@playwright/test';
import { buildApp as buildProducts } from '../../apps/products-api/src/app.js';
import { buildApp as buildOrders } from '../../apps/orders-api/src/app.js';
import { buildNbpMock } from '../../mocks/nbp/src/app.js';
import { listen, withResources } from '../helpers/resources.js';

const origin = 'https://shop.example';
const test = base.extend<{ apis: { products: string; orders: string } }>({
  apis: async ({}, use) => withResources(async (resources) => {
    const products = await listen(resources, buildProducts({ frontendOrigin: origin }), 'Public-mode Products');
    const nbp = await listen(resources, buildNbpMock(), 'Hosted-mode test NBP mock');
    const orders = await listen(resources, buildOrders({
      frontendOrigin: origin, products: { baseUrl: products }, nbp: { baseUrl: nbp },
    }), 'Public-mode Orders');
    await use({ products, orders });
  }),
});

test('both APIs expose readiness to the configured browser origin, not an unrelated origin', async ({ request, apis }) => {
  for (const url of Object.values(apis)) {
    const response = await request.get(`${url}/health`, { headers: { Origin: origin } });
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
    expect(response.headers()['access-control-allow-origin']).toBe(origin);
    expect(response.headers()['vary']).toContain('Origin');
    const unrelated = await request.get(`${url}/health`, { headers: { Origin: 'https://unrelated.example' } });
    expect(unrelated.headers()['access-control-allow-origin']).not.toBe('https://unrelated.example');
    expect(unrelated.headers()['access-control-allow-origin']).not.toBe('*');
    expect(response.headers()).not.toHaveProperty('access-control-allow-credentials');
  }
});

test('checkout preflight allows JSON and Idempotency-Key; success, replay and errors carry CORS', async ({ request, apis }) => {
  const preflight = await request.fetch(`${apis.orders}/orders`, {
    method: 'OPTIONS', headers: {
      Origin: origin, 'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type,idempotency-key',
    },
  });
  expect(preflight.status()).toBe(204);
  expect(preflight.headers()['access-control-allow-origin']).toBe(origin);
  expect(preflight.headers()['access-control-allow-methods']).toContain('POST');
  expect(preflight.headers()['access-control-allow-headers']?.toLowerCase()).toContain('idempotency-key');
  const data = { items: [
    { offerId: 'offer-101', quantity: 2, expectedUnitPrice: '89.00', expectedOfferVersion: 3 },
    { offerId: 'offer-205', quantity: 1, expectedUnitPrice: '35.00', expectedOfferVersion: 2 },
  ] };
  const headers = { Origin: origin, 'Idempotency-Key': 'hosted-checkout-test' };
  const first = await request.post(`${apis.orders}/orders`, { headers, data });
  expect(first.status()).toBe(201);
  expect(first.headers()['access-control-allow-origin']).toBe(origin);
  expect(first.headers()['access-control-expose-headers']).toContain('Location');
  const order = await first.json();
  expect(order.total).toBe('915.90');
  const replay = await request.post(`${apis.orders}/orders`, { headers, data });
  expect(replay.status()).toBe(201);
  expect(await replay.json()).toEqual(order);
  const stored = await request.get(new URL(first.headers()['location']!, apis.orders).href, { headers: { Origin: origin } });
  expect(stored.status()).toBe(200);
  expect(await stored.json()).toEqual(order);
  const conflict = await request.post(`${apis.orders}/orders`, { headers, data: { items: [{ ...data.items[0], quantity: 1 }] } });
  expect(conflict.status()).toBe(409);
  expect(conflict.headers()['access-control-allow-origin']).toBe(origin);
  const invalid = await request.post(`${apis.orders}/orders`, { headers: { Origin: origin }, data });
  expect(invalid.status()).toBe(400);
  expect(invalid.headers()['access-control-allow-origin']).toBe(origin);
});

test('public-mode PATCH cannot mutate offers, even without Origin or from the allowed origin', async ({ request, apis }) => {
  const before = await (await request.get(`${apis.products}/products`)).json();
  for (const headers of [{}, { Origin: origin }]) {
    const mutation = await request.patch(`${apis.products}/offers/offer-101`, { headers, data: { price: '0.00', stock: 0 } });
    expect(mutation.status()).toBe(404);
    expect(await mutation.json()).toEqual({ code: 'NOT_FOUND', message: 'Route not found' });
  }
  const preflight = await request.fetch(`${apis.products}/offers/offer-101`, {
    method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'PATCH' },
  });
  expect(preflight.headers()['access-control-allow-methods']).not.toContain('PATCH');
  expect(await (await request.get(`${apis.products}/products`)).json()).toEqual(before);
});
