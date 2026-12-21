export const isolated =
  process.env.VERCEL_ENV === 'preview' && ['codex/oury-consolidation', 'codex/oury-personal-assistant'].includes(process.env.VERCEL_GIT_COMMIT_REF || '');
