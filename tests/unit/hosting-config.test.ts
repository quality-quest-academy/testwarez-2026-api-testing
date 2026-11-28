import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { parse } from 'yaml';
import { frontendConfig } from '../../apps/frontend/vite.config.js';

it('keeps the hosted demo scoped to three new, explicitly free resources', () => {
  const blueprint = parse(readFileSync('render.yaml', 'utf8'));
  expect(Object.keys(blueprint).sort()).toEqual(['previews', 'projects']);
  expect(blueprint.previews.generation).toBe('off');
  expect(blueprint.projects).toHaveLength(1);
  expect(blueprint.projects[0].name).toBe('TestWarez');
  const environments = blueprint.projects[0].environments;
  expect(environments).toHaveLength(1);
  expect(Object.keys(environments[0]).sort()).toEqual(['name', 'services']);
  const services = environments[0].services;
  expect(services.map((service: { name: string }) => service.name)).toEqual([
    'testwarez2026-products', 'testwarez2026-orders', 'testwarez2026-frontend',
  ]);
  for (const service of services) {
    expect(service.branch).toBe('main');
    expect(service.autoDeployTrigger).toBe('off');
    expect(service).not.toHaveProperty('disk');
    expect(service).not.toHaveProperty('scaling');
    expect(service).not.toHaveProperty('previews');
    if (service.runtime !== 'static') {
      expect(service.plan).toBe('free');
      expect(service.healthCheckPath).toBe('/health');
      expect(service.dockerContext).toBe('.');
      expect(service.dockerfilePath).toBe('./Dockerfile');
    }
    for (const variable of service.envVars) {
      if (variable.fromService) {
        expect(variable.fromService).not.toHaveProperty('property'); // No private host/hostport.
        // Render's planner rejects references to variables that are themselves
        // references. Use the provider's external URL directly, without aliases.
        expect(variable.fromService.envVarKey).toBe('RENDER_EXTERNAL_URL');
      }
    }
  }
  expect(services[2].domains).toEqual(['testwarez2026.qualityquest.academy']);
  const productsEnv = Object.fromEntries(services[0].envVars.map((entry: { key: string; value?: string }) => [entry.key, entry.value]));
  expect(productsEnv.ENABLE_DEMO_MUTATIONS).toBe('false');
  expect(productsEnv.NODE_ENV).toBe('production');
  expect(productsEnv.PRODUCTS_DATABASE_PATH).toBe('/tmp/products.db');
});

it('fails hosted builds rather than silently using a missing proxy or embedding URL credentials', () => {
  for (const publicProducts of ['', '/api/products', 'http://products.example', 'https://user:secret@products.example']) {
    expect(() => frontendConfig({ hostedDemo: true, publicProducts, publicOrders: 'https://orders.example' })).toThrow();
  }
});

it('embeds only explicitly public API URLs while retaining local proxy defaults', () => {
  const local = frontendConfig();
  expect(local.define?.['import.meta.env.VITE_PRODUCTS_URL']).toBe('"/api/products"');
  expect(local.define?.['import.meta.env.VITE_ORDERS_URL']).toBe('"/api/orders"');
  const hosted = frontendConfig({ publicProducts: 'https://products.example/', publicOrders: 'https://orders.example', hostedDemo: true });
  expect(hosted.envDir).toBe(false);
  expect(hosted.define?.['import.meta.env.VITE_PRODUCTS_URL']).toBe('"https://products.example"');
  expect(hosted.define?.['import.meta.env.VITE_ORDERS_URL']).toBe('"https://orders.example"');
  expect(hosted.define?.['import.meta.env.VITE_HOSTED_DEMO']).toBe('true');
});
