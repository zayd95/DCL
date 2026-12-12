import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Board } from './Board';
import type { Lot } from './model';
const day = (n: number) =>
  new Date(Date.now() + 86400000 * n).toISOString().slice(0, 10);
const common = {
  unit: 'carton',
  supplier: 'Export Démo',
  expiry: day(120),
  cost: 63000,
  invoice: 'DEMO-101',
};
const review = {
  revision: 1,
  owner: 'BOXUS',
  payer: 'ODS',
  expected: 1400,
  fees: 2800000,
  evidence: 'Transit · pièce fictive 14',
  date: day(-7),
  by: 'Finance',
};
const seed: Lot[] = [
  {
    ...common,
    id: '5',
    productId: 'BF',
    product: 'Buffle désossé · 20 kg',
    lot: 'BF-53',
    container: 'DEMO 405',
    invoice: 'DEMO-105',
    stock: 120,
    received: 220,
    expiry: day(3),
    reviews: [{ ...review, payer: 'BOXUS', expected: 220, fees: 440000 }],
    sales: [
      {
        ref: 'FV-021',
        client: 'Hôtel Démo',
        clientId: 'hd',
        uniqueClient: true,
        eligible: true,
        settled: true,
        issued: day(-6),
        due: day(-2),
        qty: 80,
        amount: 5600000,
        paid: 5600000,
        receipts: [
          {
            date: day(-3),
            ref: 'DEMO-R4',
            method: 'virement',
            amount: 5600000,
          },
        ],
      },
      {
        ref: 'FV-022',
        client: 'Cuisine Démo',
        clientId: 'cu',
        uniqueClient: true,
        eligible: false,
        settled: true,
        issued: day(-5),
        due: day(-3),
        qty: 20,
        amount: 1100000,
        paid: 1100000,
        receipts: [
          {
            date: day(-4),
            ref: 'DEMO-R5',
            method: 'virement',
            amount: 1100000,
          },
        ],
      },
    ],
  },
  {
    ...common,
    id: '1',
    productId: 'BF',
    product: 'Buffle désossé · 20 kg',
    container: 'DEMO 401',
    lot: 'BF-41',
    stock: 500,
    received: 1400,
    sales: [
      {
        ref: 'FV-008',
        uniqueClient: true,
        clientId: 'mc',
        client: 'Marché Démo',
        amount: 44000000,
        qty: 625,
        paid: 32000000,
        receipts: [
          {
            date: day(-3),
            method: 'virement',
            ref: 'DEMO-R0',
            amount: 32000000,
          },
        ],
        due: day(-6),
      },
      {
        ref: 'FV-013',
        uniqueClient: true,
        clientId: 'cd',
        client: 'Comptoir Démo',
        amount: 19800000,
        qty: 275,
        paid: 15000000,
        receipts: [
          {
            date: day(-3),
            method: 'virement',
            ref: 'DEMO-R1',
            amount: 15000000,
          },
        ],
        due: day(5),
      },
    ],
    reviews: [review],
  },
  {
    ...common,
    id: '2',
    product: 'Emmental · 15 kg',
    cost: 51000,
    container: 'DEMO 402',
    lot: 'EM-09',
    invoice: 'DEMO-102',
    expiry: day(9),
    stock: 180,
    received: 790,
    sales: [
      {
        ref: 'FV-011',
        uniqueClient: true,
        clientId: 'cu',
        client: 'Cuisine Démo',
        amount: 36000000,
        qty: 600,
        paid: 28000000,
        receipts: [
          {
            date: day(-3),
            method: 'virement',
            ref: 'DEMO-R2',
            amount: 28000000,
          },
        ],
        due: day(-2),
      },
    ],
    reviews: [{ ...review, owner: 'ODS', expected: 800, fees: 1580000 }],
  },
  {
    ...common,
    id: '3',
    product: 'Panneau noir · 18 mm',
    unit: 'pièce',
    container: 'DEMO 403',
    invoice: 'DEMO-103',
    lot: 'PM-18',
    expiry: null,
    stock: 460,
    received: 1000,
    cost: 16000,
    sales: [
      {
        ref: 'FV-009',
        client: 'Atelier Démo',
        amount: 12420000,
        qty: 540,
        paid: 12420000,
        receipts: [
          {
            date: day(-3),
            method: 'virement',
            ref: 'DEMO-R3',
            amount: 12420000,
          },
        ],
        due: day(-1),
      },
    ],
    reviews: [
      {
        ...review,
        owner: 'NEXTRADE',
        payer: 'NEXTRADE',
        expected: 1000,
        fees: 1400000,
      },
    ],
  },
  {
    ...common,
    id: '4',
    product: 'Huile de tournesol · 5 L',
    container: 'DEMO 404',
    invoice: 'DEMO-104',
    lot: 'HT-05',
    stock: 300,
    received: 300,
    cost: 17000,
    sales: [],
    reviews: [],
  },
];
function Demo() {
  const [lots, set] = useState(seed);
  return (
    <>
      <header
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '15px 0',
          font: 'bold 15px system-ui',
          color: '#233989',
        }}
      >
        DEPOTEK <span style={{ fontSize: 11 }}>DÉMO · DONNÉES FICTIVES</span>
      </header>
      <Board
        lots={lots}
        save={async (l, r) =>
          set(
            lots.map((x) =>
              x.id === l.id
                ? {
                    ...x,
                    reviews: [
                      {
                        ...r,
                        revision: x.reviews.length + 1,
                        date: day(0),
                        by: 'Vous',
                      },
                      ...x.reviews,
                    ],
                  }
                : x,
            ),
          )
        }
      />
      <footer style={{ font: '13px system-ui', color: '#506070' }}>
        Simulation locale. Les modifications sont effacées au rechargement.
      </footer>
    </>
  );
}
createRoot(document.getElementById('root')!).render(<Demo />);
