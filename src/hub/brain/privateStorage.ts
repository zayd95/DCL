// In the sandbox each tab owns a different PGlite ledger. Its drafts must
// survive reloads without being published to every account on the origin.
export function privateStorage(): Storage {
  return typeof __RECEPTION_PREVIEW__ !== 'undefined' && __RECEPTION_PREVIEW__
    ? sessionStorage
    : localStorage;
}
