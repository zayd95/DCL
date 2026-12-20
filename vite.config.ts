import { isolated } from './backend/isolated';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { copyFileSync, mkdirSync } from 'node:fs';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  // Same origin for scans, including the OCR language model. Loaded only on demand.
  const dir = path.resolve('public/ocr-assets');
  mkdirSync(dir, { recursive: true });
  for (const file of [
    'tesseract.js/dist/worker.min.js',
    'tesseract.js-core/tesseract-core-lstm.wasm.js',
    '@tesseract.js-data/fra/4.0.0_best_int/fra.traineddata.gz',
    'pdfjs-dist/legacy/build/pdf.worker.min.mjs',
  ])
    copyFileSync(path.resolve('node_modules', file), path.join(dir, path.basename(file)));
  const env = loadEnv(mode, '.', '');
  const fixture = isolated || mode === 'oury-fixture';
  return {
    plugins: [
      react(),
      tailwindcss(),
      fixture && {
        name: 'oury-fixture',
        enforce: 'pre',
        transformIndexHtml: {
          order: 'pre',
          handler: (html) => html.replace('/src/main.tsx', '/tests/oury/fixture.tsx'),
        },
        generateBundle(_, bundle) {
          for (const item of Object.values(bundle)) {
            if (
              item.type === 'chunk' &&
              Object.keys(item.modules).some((id) => id.endsWith('/src/hub/supabase.ts'))
            )
              this.error('Le client des données réelles ne doit jamais être inclus dans la préversion.');
          }
        },
        resolveId(id) {
          if (/^\.{1,2}\/(?:.*\/)?supabase$/.test(id)) return path.resolve('tests/oury/data.ts');
        },
      },
    ],
    define: {
      __RECEPTION_PREVIEW__: 'false',
      'process.env.GEMINI_API_KEY': fixture ? 'undefined' : JSON.stringify(env.GEMINI_API_KEY),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
    },
  };
});
