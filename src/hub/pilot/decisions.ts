import { priorities, sum, type Result } from './model';

export const fmt = (n: number) => n.toLocaleString('fr-FR') + ' F';
const age = (today: string, date: string) =>
  (Date.parse(today) - Date.parse(date)) / 86400000;
type Decision = {
  kind: string;
  priority: number;
  id: string;
  title: string;
  action: string;
  why: string;
  amount: number | null;
};
type Buyer = { name: string; qty: number; refs: Set<string> };

// Only use settled invoices. A rounded share of a partially paid invoice can look settled.
export function buyers(history: Result[], today: string) {
  const byProduct = new Map<string, Map<string, Buyer>>();
  for (const l of history) {
    if (!l.productId || !l.review || l.paid === null || l.variance) continue;
    const key = JSON.stringify([l.owner, l.productId, l.unit]);
    const pool = byProduct.get(key) ?? new Map<string, Buyer>();
    for (const s of l.sales) {
      if (
        s.commercial ||
        !s.clientId ||
        !s.eligible ||
        !s.uniqueClient ||
        !s.issued ||
        !(age(today, s.issued) >= 0 && age(today, s.issued) <= 90) ||
        !s.settled ||
        s.paid !== s.amount ||
        s.qty <= 0 ||
        s.amount <= 0
      )
        continue;
      const b = pool.get(s.clientId) ?? {
        name: s.client,
        qty: 0,
        refs: new Set<string>(),
      };
      b.qty += s.qty;
      b.refs.add(s.ref);
      pool.set(s.clientId, b);
    }
    byProduct.set(key, pool);
  }
  return (l: Result) =>
    Array.from(
      byProduct.get(JSON.stringify([l.owner, l.productId, l.unit]))?.values() ??
        [],
    ).sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name))[0];
}

export function decide(rows: Result[], today: string, history = rows) {
  const items: Decision[] = [];
  const buyer = buyers(history, today);
  let due7 = 0,
    partial = false;
  for (const l of rows) {
    const add = (
      priority: number,
      kind: string,
      title: string,
      action: string,
      why: string,
      amount: number | null = null,
    ) =>
      items.push({
        priority,
        kind,
        title,
        action,
        why: l.lot + ' · ' + l.owner + ' · ' + why,
        amount,
        id: l.id,
      });
    const r = l.review;
    const mismatch = r && r.expected !== l.received;
    if (l.paid === null) {
      partial = true;
      add(
        1,
        'payment',
        'Rapprocher les règlements',
        'Vérifier les lignes et les reçus avant toute relance.',
        l.sales.map((s) => s.ref).join(', '),
      );
    } else {
      due7 += sum(l.sales, (s) =>
        s.due >= today && age(s.due, today) <= 7 ? s.amount - s.paid! : 0,
      );
    }
    if (l.variance || mismatch)
      add(
        2,
        'count',
        'Recompter · ' + l.product,
        'Comparer le bon de réception et le stock physique.',
        (r ? 'Attendu ' + r.expected + ' · ' : '') +
          'Reçu ' +
          l.received +
          ' − vendu ' +
          l.sold +
          (l.held ? ' − confié ' + l.held : '') +
          ' − restant ' +
          l.stock +
          ' = ' +
          l.variance +
          ' (' +
          l.unit +
          ').',
      );
    if (l.held && l.days !== null && l.days <= 15)
      add(l.days<=0 ? 0 : 1,'consignment',l.product+' · '+l.held+' cartons confiés',l.days<=0?'Faire isoler les cartons et vérifier les retours.':'Vérifier les ventes et les retours dans Créances → Commerciaux.', 'DLC '+l.expiry+' · hors stock du dépôt.');
    if (l.days !== null && l.days <= 15 && l.stock > 0) {
      const value = l.landed ? Math.round(l.stock * l.landed) : null;
      const proof =
        'DLC ' +
        l.expiry +
        ' · ' +
        l.stock +
        ' (' +
        l.unit +
        ')' +
        (value !== null
          ? ' à ' +
            fmt(Math.round(l.landed!)) +
            ' environ. Valeur au coût rendu.'
          : ' · coût incomplet.');
      if (l.days <= 0)
        add(
          0,
          'hold',
          'Isoler · ' + l.product,
          'Suspendre les sorties et vérifier la DLC.',
          proof,
          value,
        );
      else if (!l.variance && !mismatch && l.landed && l.paid !== null) {
        const b = buyer(l);
        const pace = Math.ceil(l.stock / l.days);
        add(
          l.days <= 3 ? 1 : 3,
          'sell',
          l.product + ' · J−' + l.days,
          'Objectif de ' +
            pace +
            ' ' +
            l.unit +
            (pace > 1 && ['carton', 'pièce', 'sac', 'palette'].includes(l.unit)
              ? 's'
              : '') +
            ' par jour avant la DLC.' +
            (b
              ? ' Confirmer la demande auprès du client ' + b.name + '.'
              : ' Vérifier les débouchés.'),
          proof +
            ' Prix couvrant le coût unitaire dès ' +
            fmt(Math.ceil(l.landed)) +
            '.' +
            (b
              ? ' Sur 90 jours, ' +
                b.name +
                ' a acheté ' +
                b.qty +
                ' (' +
                l.unit +
                '), factures soldées ' +
                [...b.refs].join(', ') +
                '. Demande à confirmer.'
              : ''),
          value,
        );
      } else
        add(
          l.days <= 3 ? 1 : 2,
          'verify',
          'DLC dans ' + l.days + ' j · ' + l.product,
          'Vérifier le dossier avant de proposer le lot.',
          proof,
          value,
        );
    }
    if (r && r.owner !== r.payer)
      add(
        5,
        'payer',
        'Payeur déclaré ' + r.payer + ' · lot ' + r.owner,
        'Rapprocher la facture, le débit et les écritures des deux sociétés.',
        (l.invoice || 'Facture à identifier') +
          ' · ' +
          r.evidence +
          '. Coût estimé du lot reçu, dette non établie.',
        l.landed ? Math.round(l.received * l.landed) : null,
      );
    if (!l.landed)
      add(
        6,
        'cost',
        'Compléter · ' + l.product,
        'Vérifier le prix d’achat et les frais avant de calculer la marge.',
        l.invoice || 'Facture à identifier',
      );
    else {
      const cost = l.landed;
      const losses = l.sales.filter((s) => s.qty * cost > s.amount);
      const gap = Math.round(sum(losses, (s) => s.qty * cost - s.amount));
      if (gap > 0)
        add(
          4,
          'loss',
          'Ventes sous le coût rendu',
          'Vérifier le tarif et les remises avant la prochaine vente.',
          losses
            .map(
              (s) =>
                s.ref +
                ' · coût ' +
                fmt(Math.round(s.qty * cost)) +
                ' contre ' +
                fmt(s.amount) +
                ' facturés',
            )
            .join(' / ') +
            '. Marge du lot sur les ventes ' +
            fmt(l.margin!) +
            '.',
          gap,
        );
    }
  }
  for (const c of priorities(rows, today)) {
    const late = age(today, c.oldest);
    items.push({
      priority: 3,
      kind: 'late',
      title: c.client + ' · ' + late + ' j de retard',
      amount: c.amount,
      id: c.id,
      action: 'Vérifier les règlements et convenir d’une date de paiement.',
      why:
        [...c.refs].join(', ') +
        ' · parts facturées moins règlements affectés dans la sélection. Première échéance ' +
        c.oldest +
        '.',
    });
  }
  items.sort(
    (a, b) =>
      a.priority - b.priority ||
      (b.amount ?? 0) - (a.amount ?? 0) ||
      a.id.localeCompare(b.id),
  );
  return { items, due7, partial };
}
