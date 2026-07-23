import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import electron from 'vite-plugin-electron/simple';
import { fileURLToPath } from 'node:url';

/**
 * Only NATIVE modules stay external.
 *
 * Two failed approaches got us here, both worth recording:
 *
 * 1. Bundling everything. `unzipper` requires '@aws-sdk/client-s3' inside
 *    Open.s3_v3(), a function this app never calls, but Rollup hoisted the
 *    require to the top of the bundle. The installed app died instantly with
 *    "Cannot find module '@aws-sdk/client-s3'".
 *
 * 2. Externalising every production dependency. That fixed the AWS problem
 *    but exposed a worse one: electron-builder itself depends on
 *    archiver@5.3.2 while this app uses archiver@7.0.1. npm hoists our
 *    archiver-utils@5 to the top of node_modules; electron-builder's packer
 *    then re-files it under archiver/node_modules/ inside the asar, where
 *    zip-stream — still at the top level — cannot resolve it. "Cannot find
 *    module 'archiver-utils'".
 *
 * So: bundle everything that is plain JavaScript, keep only the native
 * addons external, and alias away the one import that cannot be resolved.
 * No node_modules resolution happens at runtime, so no hoisting conflict
 * with the build tool can reach the packaged app.
 */
const NATIVE_MODULES = ['better-sqlite3', '@node-rs/argon2'];
const external = [...NATIVE_MODULES, 'electron'];

const alias = {
  // See electron/stubs/aws-sdk-client-s3.ts
  '@aws-sdk/client-s3': fileURLToPath(new URL('./electron/stubs/aws-sdk-client-s3.ts', import.meta.url)),
};

export default defineConfig({
  plugins: [
    react(),
    electron({
      main: {
        entry: 'electron/main.ts',
        vite: {
          resolve: { alias },
          build: { outDir: 'dist-electron', rollupOptions: { external } },
        },
      },
      preload: {
        input: 'electron/preload.ts',
        vite: { build: { outDir: 'dist-electron', rollupOptions: { external } } },
      },
    }),
  ],
  build: { outDir: 'dist', emptyOutDir: true },
  server: { port: 5273, strictPort: true },
});
