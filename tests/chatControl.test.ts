import test from 'node:test';
import assert from 'node:assert/strict';
import {
  localStatement,
  extracted,
  compareFiles,
  asksAudit,
} from '../src/hub/pilot/chatControl';
import { prepareFile } from '../src/hub/attach';
import * as XLSX from 'xlsx';
const csv = (s: string) =>
  prepareFile(new File([s], 'releve.csv', { type: 'text/csv' })).then(
    localStatement,
  );
const header = 'Date;Référence;Débit;Crédit FCFA\n';
test('Excel, CSV et contrôle automatique des crédits sans débit ni écriture', async () => {
  const rows = await csv(
    header + '13/12/2026;A;450;\n13/12/2026;001;;250 000,00\n13/12/2026;B;;100',
  );
  assert.equal(rows?.length, 2);
  assert.equal(rows![0].ref, '001');
  const result = await compareFiles(
    [rows!],
    async <T>(name: string, args: Record<string, unknown>) => {
      assert.equal(name, 'direction_receipts');
      assert.deepEqual(args, { p_start: '2026-12-13', p_end: '2026-12-13' });
      return [rows![0], { ...rows![1], amount: 120 }] as T;
    },
  );
  assert.match(result, /1 concordance · 1 à vérifier/);
  assert.match(result, /Montants différents/);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    book,
    XLSX.utils.aoa_to_sheet([
      ['Date', 'Ref', 'Crédit'],
      [{ t: 'n', v: 46369, z: 'm/d/yy' }, '001', 100],
    ]),
    'Banque',
  );
  const file = await prepareFile(
    new File(
      [XLSX.write(book, { type: 'array', bookType: 'xlsx' })],
      'Banque.xlsx',
    ),
  );
  assert.equal((await localStatement(file))?.[0].day, '2026-12-13');
});
test('extraction IA invalide, dates et devises rejetées', async () => {
  const names = [{ name: 'banque.pdf' }];
  assert.equal(extracted('facture', names), null);
  assert.throws(() => extracted('DEPOTEK_CREDITS null', names));
  assert.throws(() =>
    extracted('DEPOTEK_CREDITS [[["2026-02-30","A",2]]]', names),
  );
  await assert.rejects(csv(header + '01/01/2026;A;;50 USD'));
  await assert.rejects(csv(header + '01/01/2026;A;;illisible'));
  assert.ok(asksAudit('Lance les contrôles'));
});
test('plusieurs fichiers et références dupliquées', async () => {
  const rows = extracted(
    'DEPOTEK_CREDITS [[["2026-12-13","A",10],["2026-12-13","A",10]],[["2026-12-13","",10]]]',
    [{ name: 'un.pdf' }, { name: 'deux.jpg' }],
  );
  const text = await compareFiles(rows!, async <T>() => [] as T, true);
  assert.match(text, /Doublon/);
  assert.match(text, /Référence absente/);
});
