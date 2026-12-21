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
  const preview = mode === 'recette' || (process.env.VERCEL_ENV === 'preview' && ['codex/oury-consolidation', 'codex/oury-personal-assistant'].includes(process.env.VERCEL_GIT_COMMIT_REF || ''));
  const env = loadEnv(mode, '.', '');
  return {
    plugins: [react(), tailwindcss(), preview && {
      name: 'closed-recette',
      enforce: 'pre',
      transform(source, id) {
        if (!id.endsWith('/src/hub/supabase.ts')) return;
        return "import { supabase } from '../../tests/recette/local'; export { supabase }; export const SUPABASE_URL = 'https://invalid.invalid';\n" + source.slice(source.indexOf('export type Role'));
      },
      generateBundle(_, bundle) {
        for (const item of Object.values(bundle))
          if (item.type === 'chunk' && /upvxglsoscvqtkdfekpi|sb_publishable_/.test(item.code))
            this.error('Client de production interdit dans la recette');
      },
    }],
    define: {
      __OURY_CONVERSATION_PREVIEW__: 'false',
      __RECEPTION_PREVIEW__: JSON.stringify(preview),
      'process.env.GEMINI_API_KEY': preview ? 'undefined' : JSON.stringify(env.GEMINI_API_KEY),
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
