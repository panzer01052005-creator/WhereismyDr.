import { defineConfig } from 'cf/config';
import * as entrypoint from './src/worker.mjs' with { type: 'cf-worker' };

export default defineConfig({
  worker: {
    name: 'whereismydr',
    compatibilityDate: '2026-12-21',
    compatibilityFlags: ['nodejs_compat'],
    entrypoint,
    assets: {
      runWorkerFirst: ['/*', '!/assets/*', '!/robots.txt', '!/sitemap.xml']
    },
    observability: {
      enabled: true,
      logs: { enabled: true },
      traces: { enabled: true, headSamplingRate: 0.05 },
      issues: { enabled: true }
    }
  }
});
