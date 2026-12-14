import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

/** Not bundled: the app's own copies are used (dependencies included, so the app never ends up with two) */
const EXTERNAL = ['react', 'react-dom', '@tanstack/react-table', '@tanstack/react-virtual', 'maplibre-gl', '@kazamap/react-maplibre-draw'];
const isExternal = (id: string) => EXTERNAL.some(name => id === name || id.startsWith(`${name}/`));

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  resolve: {
    // With a linked package (npm link), React and maplibre-gl would otherwise be picked up again from its node_modules
    dedupe: ['react', 'react-dom', 'maplibre-gl'],
  },
  // maplibre-gl 6 loads its worker from a file next to it, which dependency pre-bundling does not copy (404)
  optimizeDeps: { exclude: ['maplibre-gl'] },
  server: {
    port: 5173,
    open: true,
  },
  // `npm test` (vitest run). Tests run without a DOM by default; a test that needs one starts with `// @vitest-environment jsdom`
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test/setup.ts'],
  },
  // `vite build --mode demo` builds the demo app (index.html) into dist-demo for GitHub Pages, with relative asset paths
  // so it works under /<repository>/. Any other mode builds the library
  base: mode === 'demo' ? './' : undefined,
  build:
    mode === 'demo'
      ? {
          outDir: 'dist-demo',
          // maplibre-gl alone is about 1 MB; nothing to split for a demo
          chunkSizeWarningLimit: 1800,
        }
      : {
          lib: {
            entry: {
              index: resolve(__dirname, 'src/index.ts'),
              geometry: resolve(__dirname, 'src/plugins/geometry/index.tsx'),
              styles: resolve(__dirname, 'src/styles/index.css'),
            },
            formats: ['es'],
            fileName: (_, name) => `${name}.js`,
          },
          // false by default in library mode, but a CSS file can only be an entry with it on
          cssCodeSplit: true,
          rollupOptions: {
            external: isExternal,
            output: {
              chunkFileNames: 'chunks/[name]-[hash].js',
              // The only CSS output is dist/styles.css, from the styles entry (src/styles/index.css)
              assetFileNames: '[name][extname]',
            },
          },
        },
}));
