import { defineConfig } from 'vite';
import { cloudflare } from '@cloudflare/vite-plugin';

const OPTIONAL_MONGO_PEER_DEPS = new Set([
  'kerberos',
  '@mongodb-js/zstd',
  '@aws-sdk/credential-providers',
  'gcp-metadata',
  'snappy',
  'socks',
  'mongodb-client-encryption'
]);

function stubOptionalMongoDeps() {
  const prefix = '\0wmd-optional-dep:';
  return {
    name: 'wmd-stub-optional-mongo-deps',
    enforce: 'pre',
    resolveId(source) {
      if (OPTIONAL_MONGO_PEER_DEPS.has(source)) {
        return prefix + source;
      }
      return null;
    },
    load(id) {
      if (!id.startsWith(prefix)) return null;
      const dep = id.slice(prefix.length);
      return `const err = new Error(${JSON.stringify(`Optional dependency ${dep} is not bundled for Cloudflare Workers.`)});\nexport const kModuleError = err;\nexport default { kModuleError: err };\n`;
    }
  };
}

export default defineConfig({
  plugins: [stubOptionalMongoDeps(), cloudflare()],
  publicDir: 'public',
  build: {
    commonjsOptions: {
      include: [/node_modules/, /server[\\/]/, /lib[\\/]/],
      transformMixedEsModules: true
    }
  }
});
