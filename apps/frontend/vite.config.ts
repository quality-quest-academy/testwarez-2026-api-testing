import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export function frontendConfig({
  products = process.env.FRONTEND_PRODUCTS_URL ?? 'http://localhost:3001',
  orders = process.env.FRONTEND_ORDERS_URL ?? 'http://localhost:3002',
  indicativeFx = process.env.FRONTEND_FX_URL ?? 'http://localhost:3003/api/exchangerates/rates/a/eur/',
  publicProducts = process.env.FRONTEND_PUBLIC_PRODUCTS_URL ?? '/api/products',
  publicOrders = process.env.FRONTEND_PUBLIC_ORDERS_URL ?? '/api/orders',
  hostedDemo = process.env.FRONTEND_HOSTED_DEMO === 'true',
} = {}) {
  if (hostedDemo) {
    for (const value of [publicProducts, publicOrders]) {
      let url: URL;
      try { url = new URL(value); }
      catch { throw new Error('Hosted demo requires explicit public Products and Orders origins'); }
      const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
      if (url.username || url.password || url.search || url.hash || url.pathname !== '/'
        || url.protocol !== 'https:' && !(loopback && url.protocol === 'http:')) {
        throw new Error('Hosted API origins must be credential-free HTTPS URLs (HTTP loopback is allowed for isolated tests)');
      }
    }
  }
  // The local UI host forwards API requests, not business logic. Only Orders
  // resolves authoritative prices/FX. No root .env or credentials are loaded.
  const proxy = {
    '/api/products': { target: products, rewrite: (path: string) => path.replace(/^\/api\/products/, '') },
    '/api/orders': { target: orders, rewrite: (path: string) => path.replace(/^\/api\/orders/, '') },
  };
  return defineConfig({
    root: fileURLToPath(new URL('.', import.meta.url)),
    envDir: false,
    define: {
      'import.meta.env.VITE_INDICATIVE_FX_URL': JSON.stringify(indicativeFx),
      'import.meta.env.VITE_PRODUCTS_URL': JSON.stringify(publicProducts.replace(/\/$/, '')),
      'import.meta.env.VITE_ORDERS_URL': JSON.stringify(publicOrders.replace(/\/$/, '')),
      'import.meta.env.VITE_HOSTED_DEMO': JSON.stringify(hostedDemo),
    },
    server: { host: '127.0.0.1', port: 5173, strictPort: true, proxy },
    preview: { port: 5173, strictPort: true, proxy },
  });
}

export default frontendConfig();
