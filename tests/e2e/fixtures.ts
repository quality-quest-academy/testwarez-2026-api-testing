import { join } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { test as base } from '@playwright/test';
import { build, preview } from 'vite';
import { frontendConfig } from '../../apps/frontend/vite.config.js';
import { startBackend } from '../helpers/backend.js';
import { temporaryDirectory, withResources } from '../helpers/resources.js';

// Static assets with NO API proxy: the browser exercises actual API CORS and
// checkout preflight on different loopback ports, never public Render/live NBP.
export const test = base.extend<{
  deployment: { shop: string; products: string; orders: string };
  shop: string; products: string; orders: string;
}>({
  deployment: async ({}, use) => withResources(async (resources) => {
    const directory = await temporaryDirectory(resources, 'testwarez-browser-');
    const outDir = join(directory, 'frontend');
    await mkdir(outDir);
    // Bind first so APIs can allow this exact, OS-assigned browser origin.
    const frontend = await preview({
      ...frontendConfig(),
      configFile: false as const,
      build: { outDir },
      preview: { host: '127.0.0.1', port: 0, strictPort: false, proxy: {} },
    });
    resources.defer('Vite preview', () => frontend.close());
    const address = frontend.httpServer.address();
    if (!address || typeof address === 'string') throw new Error('Frontend did not bind a TCP port');
    const shop = `http://127.0.0.1:${address.port}`;
    const { products, orders, nbp } = await startBackend(resources, directory, { frontendOrigin: shop });
    await build({
      ...frontendConfig({
        publicProducts: products, publicOrders: orders,
        indicativeFx: `${nbp}/api/exchangerates/rates/a/eur/`, hostedDemo: true,
      }),
      configFile: false,
      build: { outDir, emptyOutDir: true },
    });
    await use({ shop, products, orders });
  }),
  shop: async ({ deployment }, use) => { await use(deployment.shop); },
  products: async ({ deployment }, use) => { await use(deployment.products); },
  orders: async ({ deployment }, use) => { await use(deployment.orders); },
});
