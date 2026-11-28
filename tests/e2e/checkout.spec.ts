import { test } from './fixtures.js';
import { expect } from '@playwright/test';
import { browserCheckout } from '../scenarios/browser-checkout.js';

test('readiness recovery → catalog → cart → explicit conflict review → checkout → confirmation', async ({ page, request, shop, products, orders }) => {
  // This fault targets only readiness, before the real checkout journey. No
  // interception hides Products or indicative FX CORS. The journey later loses
  // one successful response deliberately, then replays through real browser CORS.
  await page.route('https://api.nbp.pl/**', (route) => route.abort());
  let submissions = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url() === `${orders}/orders`) submissions++;
  });
  await page.clock.install();
  await page.route(`${orders}/health`, (route) => route.fulfill({ status: 503, json: { status: 'sleeping' } }));
  await page.goto(shop);
  const readiness = page.getByRole('region', { name: 'Service readiness' });
  await expect(page.getByText('Demo data may reset', { exact: true })).toBeVisible();
  await expect(readiness).toContainText('Products API: ready');
  await expect(readiness).toContainText('Orders API: waiting');
  await expect(page.getByRole('button', { name: 'Place order', exact: true })).toBeDisabled();
  await page.clock.fastForward(120_001);
  await expect(readiness).toContainText('Orders API: unavailable');
  await expect(page.getByRole('status')).toContainText('no order was submitted');
  expect(submissions).toBe(0);
  await page.unroute(`${orders}/health`);
  await page.getByRole('button', { name: 'Retry service readiness', exact: true }).click();
  await expect(readiness).toContainText('Products API: ready · Orders API: ready');
  await expect(page.getByRole('status')).toContainText('APIs ready');
  expect(submissions).toBe(0);

  await browserCheckout({ page, request, shop, products, orders, recoverLostResponse: true });
  expect(submissions).toBe(3); // Conflict, revised checkout, explicit same-key replay.
});
