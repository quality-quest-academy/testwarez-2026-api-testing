import { expect, type Page, type APIRequestContext } from '@playwright/test';
import { ShopPage } from '../e2e/pages/shop-page.js';

export async function browserCheckout({ page, request, shop, products, orders, recoverLostResponse = false }: {
  page: Page; request: APIRequestContext; shop: string; products: string; orders: string;
  recoverLostResponse?: boolean;
}) {
  // Defense in depth: this flow must never contact the public FX provider.
  await page.route('https://api.nbp.pl/**', (route) => route.abort());
  const storefront = new ShopPage(page, shop);
  await storefront.open();
  await expect(storefront.catalogHeading).toBeVisible();
  await expect(storefront.offerButton('offer-102')).toBeDisabled();
  await storefront.addOffer('Demo keyboard', 'Alpha');
  await storefront.setQuantity('Demo keyboard', 'Alpha', 2);
  await storefront.addOffer('Demo mouse', 'Gamma');
  await expect(storefront.indicativeTotal).toHaveText('Indicative total: 915.90 PLN');
  await storefront.reload();
  await expect(storefront.quantity('Demo keyboard', 'Alpha')).toHaveValue('2');
  // Test-data arrangement only: change stock/version after the shopper accepted
  // the offer. API tests already prove conflict codes and transactional writes.
  const update = await request.patch(`${products}/offers/offer-101`, { data: { stock: 7 } });
  expect(update.ok()).toBe(true);
  let submissions = 0;
  const attempts: { key: string | undefined; body: string | null }[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url() === `${orders}/orders`) {
      submissions++;
      attempts.push({ key: request.headers()['idempotency-key'], body: request.postData() });
    }
  });
  await storefront.placeOrder();
  await expect(storefront.status).toContainText('OFFER_CHANGED');
  await expect(storefront.placeOrderButton).toBeDisabled();
  await expect(storefront.acceptedOffer('89.00 EUR · version 3')).toBeVisible();
  await expect(storefront.currentOffer('89.00 EUR · version 4 · 7 available')).toBeVisible();
  await expect(storefront.confirmationHeading).toHaveCount(0);
  await storefront.acceptCurrentOffers();
  await expect(storefront.status).toContainText('Press Place order');
  expect(submissions).toBe(1); // Refresh and acceptance are not checkout retries.
  let lostOrderId: string | undefined;
  if (recoverLostResponse) {
    // Local-only response-loss fault. The real server creates the order; its
    // response is lost once. The subsequent browser replay is NOT intercepted.
    await page.route(`${orders}/orders`, async (route) => {
      const response = await route.fetch();
      expect(response.status()).toBe(201);
      lostOrderId = (await response.json()).id;
      await route.abort('failed');
    }, { times: 1 });
  }
  await storefront.placeOrder();
  if (recoverLostResponse) {
    await expect(storefront.status).toContainText('Checkout response was not received');
    expect(submissions).toBe(2);
    await storefront.reload();
    const retry = page.getByRole('button', { name: 'Retry same checkout', exact: true });
    await expect(retry).toBeDisabled();
    await expect(page.getByRole('region', { name: 'Service readiness' })).toContainText('Products API: ready · Orders API: ready');
    expect(submissions).toBe(2); // Reload/readiness never replay the uncertain POST.
    await page.getByRole('checkbox', { name: 'I understand that retrying after an Orders reset can create another order.', exact: true }).check();
    await expect(retry).toBeEnabled();
    expect(submissions).toBe(2); // Acknowledgement itself also never submits.
    await retry.click();
  }
  const confirmation = storefront.confirmation;
  await expect(confirmation).toContainText('Final total from Orders: 915.90 PLN');
  await expect(confirmation).toContainText('Demo keyboard × 2');
  await expect(confirmation).toContainText('Demo mouse × 1');
  expect(submissions).toBe(recoverLostResponse ? 3 : 2);
  if (recoverLostResponse) {
    expect(attempts[2]).toEqual(attempts[1]);
    expect(lostOrderId).toBeTruthy();
    await expect(confirmation).toContainText(lostOrderId!);
  }
  await expect(storefront.placeOrderButton).toBeDisabled();
}
