import test from 'node:test';
import assert from 'node:assert/strict';
import { capital, reorder, margins, runAgents } from '../src/hub/brain/agents';
import {
  understand,
  localRead,
  refersToFile,
  explainError,
  bilingual,
} from '../src/hub/brain/language';
import { salesQuestion } from '../src/hub/pilot/commercial';
import type { Lot } from '../src/hub/pilot/model';
import type { Entry } from '../src/hub/screens/repLedger';
import { localStatement } from '../src/hub/pilot/chatControl';
import { prepareFile } from '../src/hub/attach';
import * as XLSX from 'xlsx';
const today = '2026-12-13';
const sale = {
  client: 'Boutique',
  clientId: '1',
  uniqueClient: true,
  eligible: true,
  settled: true,
  qty: 2,
  amount: 2400,
  paid: 2400,
  due: today,
};
const lot: Lot = {
  id: 'L',
  lot: 'AB',
  product: 'Poisson',
  productId: 'P',
  unit: 'carton',
  container: null,
  supplier: null,
  invoice: null,
  received: 16,
  stock: 10,
  expiry: '2026-12-18',
  cost: 900,
  reviews: [
    {
      owner: 'ODS',
      payer: 'ODS',
      revision: 1,
      date: today,
      by: 'a',
      evidence: 'P',
      fees: 1600,
      expected: 16,
    },
  ],
  sales: ['2026-11-25', '2026-12-02', '2026-12-09'].map((issued) => ({
    ...sale,
    issued,
    ref: issued,
  })),
};
test('Rythme hebdomadaire, stock disponible et réassort estimé dans trois jours', () => {
  assert.match(reorder([lot], today), /dans 3 j/);
  assert.doesNotMatch(reorder([lot, { ...lot, stock: 0 }], today), /Boutique/);
  for (const patch of [
    { commercial: true },
    { eligible: false },
    { uniqueClient: false },
    { settled: false },
    { issued: today },
  ])
    assert.doesNotMatch(
      reorder(
        [{ ...lot, sales: lot.sales.map((s) => ({ ...s, ...patch })) }],
        today,
      ),
      /Boutique/,
    );
});
test('Pas de vente croisée entre sociétés, dates dupliquées ou lot périmé', () => {
  const old = {
    ...lot,
    stock: 0,
    received: 6,
    reviews: [{ ...lot.reviews[0], expected: 6 }],
  };
  const next = {
    ...lot,
    stock: 16,
    sales: [],
    reviews: [{ ...lot.reviews[0], owner: 'BOXUS' }],
  };
  assert.doesNotMatch(reorder([old, next], today), /Boutique/);
  assert.doesNotMatch(reorder([{ ...lot, expiry: today }], today), /Boutique/);
  assert.doesNotMatch(
    reorder(
      [{ ...lot, sales: [lot.sales[0], lot.sales[0], lot.sales[1]] }],
      today,
    ),
    /Boutique/,
  );
});
test('Marge après frais, vente au rythme requis et coût inconnu', () => {
  assert.match(margins([lot], today), /400 F pour ce volume/);
  assert.match(margins([{ ...lot, cost: 1500 }], today), /Prix à revoir/);
  for (const patch of [
    { cost: null },
    { stock: 20 },
    { expiry: today },
    { reviews: [] },
  ])
    assert.match(margins([{ ...lot, ...patch }], today), /Aucun lot/);
});
test('Avances isolées, exposition et échéances', () => {
  const report = capital(
    {
      accounts: ['A', 'B'].map((id) => ({ id, name: id, ceiling: 0 })),
      stock: [],
      events: [
        {
          account: 'A',
          amount: 50,
          held: 3,
          price: 10,
          outstanding: 50,
          due: '2026-12-10',
        },
        { account: 'B', amount: -100, held: 0, price: 0 },
      ] as Entry[],
    },
    today,
  );
  assert.match(report, /80 F/);
  assert.match(report, /3 j/);
});
test('Deux lectures simultanées pour trois agents, panne isolée', async () => {
  const calls: string[] = [];
  const result = runAgents('all', async <T>(name: string) => {
    calls.push(name);
    if (name === 'rep_snapshot') throw Error('offline');
    return [lot] as T;
  }, today);
  assert.deepEqual(calls, ['pilot_snapshot', 'rep_snapshot']);
  const out = await result;
  assert.match(out, /Boutique/);
  assert.match(out, /indisponibles/);
});
test('Wolof et fautes courantes sans correction des données', () => {
  assert.equal(understand('Lan laa war a jaay tey ?').intent, 'margins');
  assert.equal(understand('Kan moo yor sama xaalis ?').intent, 'capital');
  assert.equal(
    salesQuestion(understand('Moussa dafa bëgg 50 karton ci 15 000 F').query)
      ?.kind,
    'simulation',
  );
  assert.equal(
    salesQuestion(understand('brif comercial').query)?.kind,
    'brief',
  );
  assert.match(bilingual(margins([lot], today)), /30 fan/);
  assert.equal(
    understand('Vends 40 cartons à Aziz à 15000').query,
    'Vends 40 cartons à Aziz à 15000',
  );
  assert.ok(localRead('Lis ce PDF'));
  assert.ok(refersToFile('page 2 du document'));
  assert.ok(!refersToFile('Stock ?'));
  assert.match(explainError(Error('JWT expired')), /Reconnecte/);
});
test('Excel multi-feuilles, dates et références, erreur explicitée', async () => {
  const workbook = XLSX.utils.book_new();
  for (const name of ['A', 'B'])
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet([
        ['Date', 'Référence', 'Crédit'],
        [today, name, 250000],
      ]),
      name,
    );
  const file = await prepareFile(
    new File(
      [XLSX.write(workbook, { type: 'array', bookType: 'xlsx' })],
      'V.xlsx',
    ),
  );
  assert.deepEqual(
    (await localStatement(file))?.map((x) => x.ref),
    ['A', 'B'],
  );
  await assert.rejects(
    localStatement(
      await prepareFile(
        new File(['Date;Ref;Credit\n2026-02-30;QQ;250'], 'c.csv'),
      ),
    ),
    /ligne 2/,
  );
});
import { inspectFiles } from '../src/hub/brain/documents';
test('Dossier mixte, ne transmettre que le PDF au modèle et comparer une fois', async () => {
  const csv = await prepareFile(
    new File(['Date;Ref;Credit\n2026-12-10;A;100'], 'local.csv'),
  );
  const pdf = await prepareFile(new File(['sample'], 'scan.pdf'));
  const out = await inspectFiles(
    [csv, pdf],
    'analyse',
    async (body) => {
      assert.ok(!JSON.stringify(body).includes(csv.data));
      assert.ok(JSON.stringify(body).includes(pdf.data));
      return { reply: 'DEPOTEK_CREDITS [[["2026-12-10","B",200]]]' };
    },
    async (tables, ai) => {
      assert.ok(ai);
      return tables
        .flat()
        .map((t) => t.ref)
        .join(',');
    },
    () => {},
  );
  assert.equal(out.privateText, 'A,B');
});

import { reportRequest } from '../src/hub/brain/language';
test('Rapports internes et discussions métier restent distincts', () => {
  assert.equal(reportRequest('Lance les agents'), 'all');
  assert.equal(reportRequest('Réassort'), 'reorder');
  assert.equal(reportRequest('Qui va repasser commande cette semaine ?'), 'reorder');
  assert.equal(reportRequest('Quels lots approchent de la DLC avec une bonne marge ?'), 'margins');
  assert.equal(reportRequest('Quel commercial immobilise le plus de cash ?'), 'capital');
  for (const q of [
    'Comment calculer une marge ?',
    'Explique la relation entre nos lots, la marge et la DLC',
    'Si la rotation ralentit, comment financer le réassort ?',
    'Dans ce fichier, qui va repasser commande ?',
    'Combien a revendu le commercial ?',
  ]) assert.equal(reportRequest(q), undefined, q);
});
