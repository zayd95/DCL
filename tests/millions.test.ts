import test from 'node:test'; import assert from 'node:assert/strict';
import { millions } from '../src/hub/screens/millions';
test('Vue groupe : chaque ordre de grandeur s’affiche, au-delà de 100 millions aussi', () => {
  const vus = ([[0, '0'], [900, '900'], [45_000, '45 k'], [1_000_000, '1,0 M'], [11_849_663, '11,8 M'], [100_000_000, '100 M'], [323_143_901, '323 M'], [2_500_000_000, '2 500 M'], [-120_000_000, '-120 M']] as [number, string][]);
  for (const [n, s] of vus) assert.equal(millions(n), s);
});
