import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { copyFileSync, mkdirSync } from 'node:fs';
import {defineConfig, loadEnv} from 'vite';

export default defineConfig(({mode}) => {
  // Same origin for scans, including the OCR language model. Loaded only on demand.
  const dir = path.resolve('public/ocr-assets');
  mkdirSync(dir, {recursive:true});
  for (const file of [
    'tesseract.js/dist/worker.min.js',
    'tesseract.js-core/tesseract-core-lstm.wasm.js',
    '@tesseract.js-data/fra/4.0.0_best_int/fra.traineddata.gz',
    'pdfjs-dist/legacy/build/pdf.worker.min.mjs',
  ]) copyFileSync(path.resolve('node_modules', file), path.join(dir, path.basename(file)));
  const env = loadEnv(mode, '.', '');
  return {
    plugins: [react(), tailwindcss()],
    define: {
      'process.env.GEMINI_API_KEY': JSON.stringify(env.GEMINI_API_KEY),
      __RECEPTION_PREVIEW__: JSON.stringify(mode==='development' ||
        (process.env.VERCEL_ENV==='preview' && ['codex/reception-conteneurs','codex/oury-intake','codex/oury-science','codex/oury-home'].includes(process.env.VERCEL_GIT_COMMIT_REF||''))),
      __OURY_INVOICE_PREVIEW__: JSON.stringify(mode==='development' ||
        (process.env.VERCEL_ENV==='preview' && process.env.VERCEL_GIT_COMMIT_REF==='codex/oury-factures')),
      __OURY_CONVERSATION_PREVIEW__: JSON.stringify(mode==='development' ||
        (process.env.VERCEL_ENV==='preview' && process.env.VERCEL_GIT_COMMIT_REF==='codex/oury-conversation')),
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
