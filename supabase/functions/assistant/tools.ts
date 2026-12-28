// Outils de l'assistant DEPOTEK.
//   • Lecture : exécutés immédiatement, avec les droits de l'utilisateur (RLS).
//   • Écriture : jamais exécutés directement — une action "en attente" est créée
//     et l'utilisateur doit confirmer dans l'app.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { fcfa, qty } from "../_shared/format.ts";
import { plat, rapprocher } from "../_shared/rapprocher.ts";
import { payMethod, trouver } from "../_shared/vente.ts";
export { payMethod };

// deno-lint-ignore no-explicit-any
type Args = Record<string, any>;

const S = { type: "STRING" } as const;
const N = { type: "NUMBER" } as const;
const I = { type: "INTEGER" } as const;
const B = { type: "BOOLEAN" } as const;
const obj = (properties: Record<string, unknown>, required: string[] = []) =>
  ({ type: "OBJECT", properties, required });

// ─── Déclarations envoyées à Gemini ──────────────────────────────────────────

export const readTools = [
  {
    name: "stock_produits",
    description: "Stock de l’entreprise par produit : quantité, sociétés qui le détiennent (companies), valeur FCFA, prochaine péremption, couverture en jours, besoin de réappro.",
    parameters: obj({ recherche: { ...S, description: "Nom ou SKU partiel (optionnel)" } }),
  },
  {
    name: "stock_lots",
    description: "Détail par lot, celui qui expire le premier d’abord (sans filtre pour savoir ce qui expire bientôt) : entrepôt, chambre froide, quantité, date d'expiration, statut FEFO, conteneur, fournisseur, société propriétaire (company), client propriétaire (stock tiers).",
    parameters: obj({
      produit: { ...S, description: "Nom ou SKU partiel (optionnel)" },
      depot: { ...S, description: "Code entrepôt (optionnel)" },
      statut_fefo: { ...S, description: "EXPIRE | CRITIQUE | ATTENTION | OK (optionnel)" },
    }),
  },
  {
    name: "creances",
    description: "Encours clients : solde, montant en retard, jours de retard, et ce qui est dû à chacune de nos sociétés (companies). Avec un client : liste de ses factures ouvertes.",
    parameters: obj({ client: { ...S, description: "Nom du client (optionnel)" } }),
  },
  {
    name: "ventes",
    description: "Chiffre d'affaires, coût, marge, ventes par produit, meilleurs clients, encaissements sur une période.",
    parameters: obj({
      date_debut: { ...S, description: "AAAA-MM-JJ" },
      date_fin: { ...S, description: "AAAA-MM-JJ" },
    }, ["date_debut", "date_fin"]),
  },
  {
    name: "groupe",
    description: "Vue groupe : stock, ventes du mois, créances et caisse de CHAQUE société, puis le total sans ce que nos sociétés se vendent entre elles (between : ce qu’elles se doivent). Pour toute question sur une société ou une comparaison. Direction seulement.",
    parameters: obj({}),
  },
  {
    name: "briefing",
    description: "Synthèse complète du jour : stock, ventes d'hier, créances, lots à écouler, réappro, chambres chargées et louées.",
    parameters: obj({}),
  },
  {
    name: "alertes",
    description: "Ce qui attend une décision maintenant : impayés, lots à écouler ou expirés, produits à commander, conteneurs attendus, frais ou caisse à saisir, comptes à valider.",
    parameters: obj({}),
  },
  {
    name: "clients",
    description: "Liste des clients (nom, téléphone, type, limite de crédit, délai de paiement).",
    parameters: obj({ recherche: { ...S, description: "Nom partiel (optionnel)" } }),
  },
  {
    name: "catalogue",
    description: "Catalogue des produits (SKU, nom, catégorie, unité, poids unitaire, prix par défaut). À consulter pour rapprocher les lignes d'un document des produits existants.",
    parameters: obj({ recherche: { ...S, description: "Mot-clé (optionnel), ex. buffle, poulet, foie" } }),
  },
  {
    name: "factures",
    description: "Factures (ventes, locations) : numéro, client, dates, total, payé, statut ; avec un numéro : le détail des lignes et des paiements.",
    parameters: obj({
      client: { ...S, description: "Nom du client (optionnel)" },
      numero: { ...S, description: "Numéro exact, ex. FAC-2026-00012 (optionnel)" },
      statut: { ...S, description: "emise (non payée) | partielle | payee | annulee (optionnel)" },
      societe: { ...S, description: "Nom court de la société qui a facturé, si la personne la nomme (optionnel)" },
      date_debut: { ...S, description: "AAAA-MM-JJ (optionnel)" },
      date_fin: { ...S, description: "AAAA-MM-JJ (optionnel)" },
    }),
  },
  {
    name: "mouvements",
    description: "Historique des mouvements de stock (entrées, sorties, transferts, pertes, ajustements) avec produit, lot, entrepôt, client et motif.",
    parameters: obj({
      produit: { ...S, description: "Nom ou SKU partiel (optionnel)" },
      type: { ...S, description: "entry (entrée) | exit (sortie/vente) | transfer_in | transfer_out | adjustment | loss (perte) (optionnel)" },
      date_debut: { ...S, description: "AAAA-MM-JJ (optionnel)" },
      date_fin: { ...S, description: "AAAA-MM-JJ (optionnel)" },
    }),
  },
  {
    name: "fournisseurs",
    description: "Liste des fournisseurs (nom, pays, contact).",
    parameters: obj({}),
  },
  {
    name: "chambres",
    description: "Chambres froides par entrepôt (Almadies, Sodida…) : capacité, remplissage, produits stockés, statut libre / stock ODS / louée, locataire, loyer, fin de location.",
    parameters: obj({ entrepot: { ...S, description: "Code ou nom d'entrepôt (optionnel)" } }),
  },
];

export const writeTools = [
  {
    name: "vente",
    description: "Vente à un client : UNE facture avec une ligne par produit, sortie de stock comprise. Un seul appel par client, avec TOUS ses produits dans lignes. " +
      "L’application affiche ensuite une seule fiche à confirmer : client, lignes, prix, total, stock et crédit y sont contrôlés, et tout doute s’y règle en un geste.",
    parameters: obj({
      client: { ...S, description: "Le client tel que la personne l’a écrit ou désigné, même approximatif : l’application le retrouve. Vide s’il n’est pas dit." },
      lignes: {
        type: "ARRAY", description: "Toute la commande, une ligne par produit",
        items: obj({
          produit: { ...S, description: "Code du catalogue. Jamais un autre produit à la place : si le catalogue n’a pas ce qui est demandé, laisse vide" },
          mots: { ...S, description: "Le produit tel que la personne l’a dit, ex. poulet" },
          quantite: { ...N, description: "Dans l’unité du catalogue (cartons le plus souvent). Vide si elle n’est pas dite." },
          prix_unitaire_fcfa: { ...I, description: "Seulement si la personne donne un prix" },
          societe: { ...S, description: "Notre société dont vient ce produit, seulement si la personne la nomme pour cette ligne" },
        }, ["produit", "mots"]),
      },
      depot: { ...S, description: "Seulement si la personne nomme un entrepôt" },
      delai_paiement_jours: { ...I, description: "Seulement si la personne le dit" },
      paye_fcfa: { ...I, description: "Montant déjà reçu pour cette vente, si la personne le dit. Payé comptant sans montant : -1" },
      mode_paiement: { ...S, description: "especes | wave | orange_money | virement | cheque, si la personne le dit" },
      note: { ...S, description: "Consigne de livraison, seulement si elle est dite" },
      societe: { ...S, description: "Notre société qui VEND, seulement si la personne la nomme. Sinon laisse vide : la marchandise la désigne. Une de nos sociétés qui ACHÈTE se met dans client." },
      paye_societe: { ...S, description: "Notre société qui a reçu l’argent, seulement si c’est dit" },
    }, ["lignes"]),
  },
  {
    name: "encaissement_client",
    description: "Enregistre un paiement global d'un client, imputé sur ses factures les plus anciennes.",
    parameters: obj({
      client: S, montant_fcfa: I,
      mode: { ...S, description: "especes | wave | orange_money | virement | cheque | autre" },
      reference: S,
      societe: { ...S, description: "Notre société qui reçoit l’argent, seulement si la personne la nomme" },
    }, ["client", "montant_fcfa"]),
  },
  {
    name: "encaissement_facture",
    description: "Enregistre un paiement sur une facture précise (ex. FAC-2026-00012).",
    parameters: obj({ numero_facture: S, montant_fcfa: I, mode: S, reference: S }, ["numero_facture", "montant_fcfa"]),
  },
  {
    name: "reception_lot",
    description: "Réception d'un lot dans un entrepôt et une chambre froide (entrée de stock).",
    parameters: obj({
      produit: S, quantite: N, numero_lot: S, depot: S,
      date_expiration: { ...S, description: "AAAA-MM-JJ" },
      cout_unitaire: N, devise: { ...S, description: "XOF | EUR | USD" },
      taux_change_xof: { ...N, description: "Obligatoire si USD" },
      fournisseur: S, conteneur: S, reference_facture: { ...S, description: "N° de la facture fournisseur (optionnel)" },
      chambre: { ...S, description: "Chambre froide où ranger le lot (code ou nom)" },
      client_proprietaire: { ...S, description: "Si la marchandise appartient à un client (chambre louée)" },
      societe: { ...S, description: "Notre société à qui appartient ce lot, telle que la personne l’a nommée. Jamais devinée d’après le produit, le fournisseur ou l’entrepôt : vide si elle n’est pas dite" },
    }, ["produit", "quantite", "numero_lot"]),
  },
  {
    name: "transfert",
    description: "Transfert de stock entre deux entrepôts (FEFO).",
    parameters: obj({ produit: S, quantite: N, depot_depart: S, depot_arrivee: S, chambre_arrivee: { ...S, description: "Chambre froide d'arrivée (optionnel)" }, societe: { ...S, description: "Notre société dont on déplace le stock, seulement si elle est nommée" } },
      ["produit", "quantite", "depot_depart", "depot_arrivee"]),
  },
  {
    name: "inventaire",
    description: "Corrige le stock d'un lot après comptage, ou déclare une perte. Lis d'abord stock_lots pour connaître le lot et sa quantité. Manager uniquement.",
    parameters: obj({
      produit: S, numero_lot: { ...S, description: "Numéro exact lu dans stock_lots, jamais vide" }, quantite_comptee: { ...N, description: "Ce qui RESTE dans le lot. Pour une perte : quantité actuelle moins la perte" }, motif: S, depot: S,
      perte: { ...B, description: "true si casse / avarie / vol" },
    }, ["produit", "numero_lot", "quantite_comptee", "motif"]),
  },
  {
    name: "creer_client",
    description: "Crée un client.",
    parameters: obj({
      nom: S, telephone: S,
      type: { ...S, description: "grossiste | detaillant | restaurant | supermarche | locataire_froid | autre" },
      limite_credit_fcfa: I, delai_paiement_jours: I,
    }, ["nom"]),
  },
  {
    name: "louer_chambre",
    description: "Loue une chambre froide ENTIÈRE et vide à un client, au mois (loyer mensuel) ou au forfait (prix total, date de fin obligatoire). Électricité à la charge du locataire par défaut.",
    parameters: obj({
      client: S, chambre: { ...S, description: "Code ou nom de la chambre" }, entrepot: S,
      facturation: { ...S, description: "mensuel | forfait" }, prix_fcfa: I,
      debut: { ...S, description: "AAAA-MM-JJ" }, fin: { ...S, description: "AAAA-MM-JJ" },
      electricite_locataire: B, caution_fcfa: I, societe: { ...S, description: "Société qui facture, seulement si la personne la nomme" },
    }, ["client", "chambre", "facturation", "prix_fcfa"]),
  },
  {
    name: "creer_produit",
    description: "Ajoute un produit au catalogue (avant de réceptionner un produit qui n'existe pas encore). Manager uniquement.",
    parameters: obj({
      sku: { ...S, description: "Code court en majuscules, ex. BUF-HQ-20" }, nom: S,
      categorie: { ...S, description: "viande | abats | volaille | poisson | fromage | bois | matériel | autre. Bois et matériel n’ont pas de date limite." },
      unite: { ...S, description: "carton | kg | tonne | piece | sac | litre" },
      poids_unitaire_kg: N, prix_defaut_fcfa: I, delai_reappro_jours: I,
    }, ["sku", "nom", "unite"]),
  },
  {
    name: "completer_lot",
    description: "Complète un lot déjà en stock : date d'expiration et/ou coût d'achat (ex. depuis la facture fournisseur reçue après la marchandise).",
    parameters: obj({
      produit: S, numero_lot: S, date_expiration: { ...S, description: "AAAA-MM-JJ" },
      cout_unitaire: N, devise: { ...S, description: "XOF | EUR | USD" }, taux_change_xof: N,
    }, ["produit", "numero_lot"]),
  },
  {
    name: "deplacer_lot",
    description: "Range un lot ENTIER dans une autre chambre froide du même entrepôt. Une partie d’un lot ne se déplace pas : dis-le et propose le lot entier. Un seul lot du produit en stock : c’est celui-là, ne demande pas.",
    parameters: obj({ produit: S, numero_lot: S, chambre: S, entrepot: S }, ["produit", "numero_lot", "chambre"]),
  },
];

export const WRITE_TOOL_NAMES = new Set(writeTools.map((t) => t.name));

// ─── Exécution des lectures ──────────────────────────────────────────────────

export async function runReadTool(db: SupabaseClient, name: string, a: Args): Promise<unknown> {
  // Les virgules et parenthèses casseraient le filtre .or de PostgREST : « _ » vaut n'importe quel caractère,
  // sinon « Le Lagon (démo) » ne retrouve plus rien et OURY répond qu'il ne doit rien
  const clean = (s?: string) => (s ?? "").trim().replace(/[,()*%"\\]/g, "_");
  const like = (s?: string) => `%${clean(s)}%`;
  const orLike = (s?: string) => `*${clean(s)}*`;
  switch (name) {
    case "stock_produits": {
      let q = db.from("v_stock_products").select("*").order("value_xof", { ascending: false });
      if (a.recherche) q = q.or(`product_name.ilike.${orLike(a.recherche)},sku.ilike.${orLike(a.recherche)}`);
      const rows = unwrap(await q.limit(50)) as Args[];
      return rows.map((r) => ({ ...r, ...(Number(r.quantity) > 0 && Number(r.value_xof) > 0 ? { prix_de_revient_unitaire_frais_compris_xof: Math.round(Number(r.value_xof) / Number(r.quantity)) } : {}) }));
    }
    case "stock_lots": {
      let q = db.from("v_stock_lots").select(
        "sku,product_name,depot_code,room_name,lot_number,quantity,unit_type,weight_kg,value_xof,cost_unit_xof,expiry_date,days_to_expiry,fefo_status,container_no,supplier,owner_client,company",
      ).order("expiry_date", { ascending: true, nullsFirst: false });
      if (a.produit) q = q.or(`product_name.ilike.${orLike(a.produit)},sku.ilike.${orLike(a.produit)}`);
      if (a.depot) q = q.ilike("depot_code", a.depot);
      // Un filtre mal deviné ne doit jamais faire dire « rien n'expire » : les lots arrivent triés, le plus proche d'abord
      const status = String(a.statut_fefo ?? "").toUpperCase();
      const rows = unwrap(await q.limit(100)) as Args[];
      const kept = ["EXPIRE", "CRITIQUE", "ATTENTION", "OK"].includes(status) ? rows.filter((r) => r.fefo_status === status) : rows;
      return kept.length ? kept : rows;
    }
    case "creances": {
      if (a.client) {
        return unwrap(await db.from("v_receivables").select("*").ilike("client_name", like(a.client))
          .order("due_date"));
      }
      return unwrap(await db.from("v_client_balances").select("*").gt("balance_xof", 0)
        .order("overdue_xof", { ascending: false }));
    }
    case "ventes":
      return unwrap(await db.rpc("sales_summary", { p_from: a.date_debut, p_to: a.date_fin }));
    case "groupe":
      return unwrap(await db.rpc("group_view"));
    case "briefing":
      return unwrap(await db.rpc("daily_briefing"));
    case "alertes":
      return unwrap(await db.from("tasks").select("kind,severity,title,body,created_at").eq("status", "ouverte")
        .order("severity", { ascending: false }).order("created_at", { ascending: false }).limit(25));
    case "chambres": {
      let q = db.from("v_storage_rooms").select(
        "depot_name,depot_code,room_code,room_name,kind,categories,capacity_tonnes,capacity_cartons,used_tonnes,used_cartons,fill_pct,products,status,tenant,billing,price_xof,start_date,end_date,electricity_by_tenant",
      ).order("depot_code").order("room_code");
      if (a.entrepot) q = q.or(`depot_code.ilike.${orLike(a.entrepot)},depot_name.ilike.${orLike(a.entrepot)}`);
      return unwrap(await q);
    }
    case "catalogue": {
      let q = db.from("products").select("sku,name,category,unit_type,unit_weight_kg,default_price_xof").eq("active", true);
      if (a.recherche) q = q.or(`name.ilike.${orLike(a.recherche)},sku.ilike.${orLike(a.recherche)},category.ilike.${orLike(a.recherche)}`);
      return unwrap(await q.order("name").limit(200));
    }
    case "factures": {
      if (a.numero) {
        return unwrap(await db.from("invoices").select(
          "number,company,kind,issue_date,due_date,status,total_xof,paid_xof,notes,clients(name),invoice_lines(description,qty,unit_price_xof,line_total_xof),payments(amount_xof,method,reference,paid_at)",
        ).ilike("number", clean(a.numero)).limit(1));
      }
      let q = db.from("invoices").select("number,company,kind,issue_date,due_date,status,total_xof,paid_xof,clients!inner(name)")
        .order("issue_date", { ascending: false });
      if (a.client) q = q.ilike("clients.name", like(a.client));
      if (a.statut) q = q.eq("status", a.statut);
      if (a.societe) q = q.ilike("company", clean(a.societe));
      if (a.date_debut) q = q.gte("issue_date", a.date_debut);
      if (a.date_fin) q = q.lte("issue_date", a.date_fin);
      return unwrap(await q.limit(60));
    }
    case "mouvements": {
      let q = db.from("stock_movements").select(
        "created_at,type,qty,reason,lots!inner(lot_number,products!inner(name,sku)),depots(code),clients(name)",
      ).order("created_at", { ascending: false });
      if (a.produit) {
        const prods = unwrap(await db.from("products").select("id")
          .or(`name.ilike.${orLike(a.produit)},sku.ilike.${orLike(a.produit)}`).limit(30)) as { id: string }[];
        q = q.in("lots.product_id", prods.map((p) => p.id));
      }
      if (a.type) q = q.eq("type", a.type);
      if (a.date_debut) q = q.gte("created_at", a.date_debut);
      if (a.date_fin) q = q.lte("created_at", `${a.date_fin}T23:59:59`);
      return unwrap(await q.limit(80));
    }
    case "fournisseurs":
      return unwrap(await db.from("suppliers").select("name,country,contact").order("name"));
    case "clients": {
      let q = db.from("v_clients").select("name,phone,type,credit_limit_xof,payment_terms_days").eq("active", true);
      if (a.recherche) q = q.ilike("name", like(a.recherche));
      return unwrap(await q.order("name").limit(100));
    }
  }
  throw new Error(`Outil inconnu : ${name}`);
}

// ─── Écritures : résumé humain + appel RPC ───────────────────────────────────

type Label = (sku: unknown) => { name: string; unit?: string } | undefined;
/** Ce que la personne lit avant de confirmer : des noms et des quantités, jamais un code. */
export function summarizeWrite(name: string, raw: Args, label: Label = () => undefined): string {
  const item = label(raw.produit);
  const a: Args = item ? { ...raw, produit: item.name } : raw;
  const units = (n: number) => {
    const u = item?.unit === "piece" ? "pièce" : item?.unit;
    return u ? `${qty(n)} ${u}${Number(n) >= 2 && u !== "kg" ? "s" : ""} de` : `${qty(n)} ×`;
  };
  const how: Record<string, string> = { especes: "en espèces", wave: "par Wave", orange_money: "par Orange Money", virement: "par virement", cheque: "par chèque" };
  const paid = a.mode ? ` ${how[payMethod(a.mode)] ?? `(${a.mode})`}` : "";
  switch (name) {
    case "vente":
      return `${(a.lignes ?? []).some((l: Args) => l.societe) ? "Vente" : `Une facture${a.societe ? ` au nom de ${a.societe}` : ""}`} pour ${a.client} :\n` + ((a.lignes ?? []) as Args[]).map((l) => {
        const p = label(l.produit), n = Number(l.quantite), u = p?.unit === "piece" ? "pièce" : p?.unit;
        return `- ${qty(n)} ${u ? `${u}${n >= 2 && u !== "kg" ? "s" : ""} de` : "×"} ${p?.name ?? l.nom ?? l.produit}` +
          (l.prix_unitaire_fcfa ? ` à ${fcfa(l.prix_unitaire_fcfa)}` : "") + (l.societe ? `, chez ${l.societe}` : "");
      }).join("\n") + (a.depot ? `\nDepuis ${a.depot}` : "") + (Number(a.paye_fcfa) > 0 ? `\n${fcfa(a.paye_fcfa)} payés maintenant` : "") + (a.forcer_credit ? "\nMalgré le blocage (sera signalé)" : "");
    case "sortie_vente":
      return `Vendre ${units(a.quantite)} ${a.produit} à ${a.client}` +
        (a.prix_unitaire_fcfa ? `, ${fcfa(a.prix_unitaire_fcfa)} l’unité, total ${fcfa(a.quantite * a.prix_unitaire_fcfa)}` : " au prix habituel") +
        (a.depot ? ` depuis ${a.depot}` : "") + ", avec facture" + (a.forcer_credit ? ", malgré le blocage (sera signalé)" : "");
    case "encaissement_client":
      return `Encaisser ${fcfa(a.montant_fcfa)} de ${a.client}${paid}, sur ses plus anciennes factures${a.societe ? ` chez ${a.societe}` : ""}`;
    case "encaissement_facture":
      return `Encaisser ${fcfa(a.montant_fcfa)}${paid} sur la facture ${a.numero_facture}`;
    case "reception_lot":
      return `Réception ${a.societe ? `pour ${a.societe} : ` : "de "}${units(a.quantite)} ${a.produit}, lot ${a.numero_lot}` +
        (a.date_expiration ? `, expire le ${a.date_expiration}` : "") + (a.depot ? ` à ${a.depot}` : "") +
        (a.chambre ? `, chambre ${a.chambre}` : "") + (a.client_proprietaire ? ` (marchandise de ${a.client_proprietaire})` : "");
    case "transfert":
      return `Transfert de ${units(a.quantite)} ${a.produit} de ${a.depot_depart} vers ${a.depot_arrivee}${a.chambre_arrivee ? `, chambre ${a.chambre_arrivee}` : ""}${a.societe ? `, stock de ${a.societe}` : ""}`;
    case "inventaire":
      if (a.perte && a.avant > a.quantite_comptee) return `Perte déclarée : ${units(a.avant - a.quantite_comptee)} ${a.produit} en moins, lot ${a.numero_lot}${a.depot ? ` à ${a.depot}` : ""}. Il en restera ${qty(a.quantite_comptee)} sur ${qty(a.avant)} (motif : ${a.motif})`;
      return `${a.perte ? "Perte déclarée" : "Correction d'inventaire"} : ${a.produit} lot ${a.numero_lot}, ${qty(a.quantite_comptee)} comptés (motif : ${a.motif})`;
    case "creer_client":
      return `Création du client ${a.nom}` + (a.limite_credit_fcfa ? `, limite de crédit ${fcfa(a.limite_credit_fcfa)}` : "") +
        (a.delai_paiement_jours ? `, paiement à ${a.delai_paiement_jours} j` : "");
    case "louer_chambre":
      return `Location de la chambre ${a.chambre}${a.entrepot ? ` (${a.entrepot})` : ""} à ${a.client} : ` +
        (a.facturation === "forfait" ? `forfait ${fcfa(a.prix_fcfa)} jusqu'au ${a.fin}` : `${fcfa(a.prix_fcfa)} par mois`) +
        `${a.debut ? `, à partir du ${a.debut}` : ""}, électricité ${a.electricite_locataire === false ? "incluse" : "à la charge du locataire"}${a.societe ? `, au nom de ${a.societe}` : ""}`;
    case "creer_produit":
      return `Nouveau produit ${a.nom} (${a.sku}, ${a.unite}${a.poids_unitaire_kg ? `, ${qty(a.poids_unitaire_kg)} kg` : ""})` +
        (a.prix_defaut_fcfa ? `, prix ${fcfa(a.prix_defaut_fcfa)}` : "");
    case "completer_lot":
      return `Compléter le lot ${a.numero_lot} (${a.produit})` +
        (a.date_expiration ? ` : expire le ${a.date_expiration}` : "") +
        (a.cout_unitaire != null ? `${a.date_expiration ? "," : " :"} coût ${qty(a.cout_unitaire)} ${a.devise ?? "XOF"}` : "");
    case "deplacer_lot":
      return `Déplacer tout le lot ${a.numero_lot} (${a.produit}) vers ${a.chambre}`;
  }
  return name;
}

export function runWriteTool(db: SupabaseClient, name: string, a: Args): Promise<unknown> {
  const call = async (fn: string, params: Args) => unwrap(await db.rpc(fn, stripUndefined(params)));
  switch (name) {
    // Toute la commande en une seule opération : si une ligne ne passe pas, rien n'est écrit
    case "vente": {
      const vente = call("create_sale", {
        p_client: a.client, p_depot: a.depot, p_due_days: a.delai_paiement_jours, p_force: a.forcer_credit ?? false, p_notes: a.note, p_company: a.societe,
        p_lines: ((a.lignes ?? []) as Args[]).map((l) => stripUndefined({ product: l.produit, qty: l.quantite, price: l.prix_unitaire_fcfa, company: l.societe })),
      }) as Promise<Args>;
      if (!(Number(a.paye_fcfa) > 0)) return vente;
      // La facture existe : un encaissement refusé se dit, il n'annule pas la vente
      return vente.then(async (r) => {
        const factures = (r.invoices ?? [r]) as Args[], somme = Number(a.paye_fcfa), chez = factures.find((f) => f.company === a.paye_societe);
        // Tout est payé : chaque société reçoit le sien. Une partie seulement : la société qui l'a reçue a été dite.
        const parts = factures.length === 1 ? [[factures[0], somme]] : somme === Number(r.total_xof) ? factures.map((f) => [f, Number(f.total_xof)]) : chez ? [[chez, somme]] : [];
        if (!parts.length) return { ...r, paiement: { erreur: "dis quelle société a reçu l’argent" } };
        const recus = await Promise.all(parts.map(([f, x]) => call("record_payment", { p_invoice_number: (f as Args).invoice_number, p_amount_xof: x, p_method: payMethod(a.mode_paiement) ?? "especes" })
          .catch((e) => ({ erreur: e instanceof Error ? e.message : String(e) })) as Promise<Args>));
        const rate = recus.find((x) => x.erreur);
        return { ...r, paiement: rate ?? { paid_xof: recus.reduce((s, x) => s + Number(x.paid_xof), 0), balance_xof: Number(r.total_xof) - recus.reduce((s, x) => s + Number(x.paid_xof), 0) } };
      });
    }
    // Ventes d'un seul produit proposées avant la commande à plusieurs lignes
    case "sortie_vente":
      return call("dispatch_fefo", {
        p_product: a.produit, p_qty: a.quantite, p_client: a.client, p_depot: a.depot,
        p_unit_price_xof: a.prix_unitaire_fcfa, p_due_days: a.delai_paiement_jours,
        p_force: a.forcer_credit ?? false, p_notes: a.note,
      });
    case "encaissement_client":
      return call("record_client_payment", {
        p_client: a.client, p_amount_xof: a.montant_fcfa, p_method: payMethod(a.mode), p_reference: a.reference, p_company: a.societe,
      });
    case "encaissement_facture":
      return call("record_payment", {
        p_invoice_number: a.numero_facture, p_amount_xof: a.montant_fcfa, p_method: payMethod(a.mode), p_reference: a.reference,
      });
    case "reception_lot":
      return call("receive_lot", {
        p_product: a.produit, p_qty: a.quantite, p_lot_number: a.numero_lot, p_depot: a.depot,
        p_expiry_date: a.date_expiration, p_cost_unit: a.cout_unitaire, p_cost_currency: a.devise ? String(a.devise).toUpperCase() : undefined,
        p_fx_rate_to_xof: a.taux_change_xof, p_supplier: a.fournisseur, p_container_no: a.conteneur,
        p_invoice_ref: a.reference_facture, p_storage_unit: a.chambre, p_owner_client: a.client_proprietaire, p_company: a.societe,
      });
    case "transfert":
      return call("transfer_stock", {
        p_product: a.produit, p_qty: a.quantite, p_from_depot: a.depot_depart, p_to_depot: a.depot_arrivee, p_to_room: a.chambre_arrivee, p_company: a.societe,
      });
    case "inventaire":
      return call("adjust_stock", {
        p_product: a.produit, p_lot_number: a.numero_lot, p_counted_qty: a.quantite_comptee,
        p_reason: a.motif, p_depot: a.depot, p_is_loss: a.perte ?? false,
      });
    case "creer_client":
      return call("create_client", {
        p_name: a.nom, p_phone: a.telephone, p_type: a.type,
        p_credit_limit_xof: a.limite_credit_fcfa, p_payment_terms_days: a.delai_paiement_jours,
      });
    case "louer_chambre":
      return call("rent_room", {
        p_client: a.client, p_room: a.chambre, p_depot: a.entrepot, p_billing: a.facturation, p_price_xof: a.prix_fcfa,
        p_start: a.debut, p_end: a.fin, p_electricity_by_tenant: a.electricite_locataire ?? true, p_deposit_xof: a.caution_fcfa, p_company: a.societe,
      });
    case "creer_produit": {
      return (async () => unwrap(await db.from("products").insert({
        sku: String(a.sku).toUpperCase().trim(), name: a.nom, category: a.categorie ?? null,
        unit_type: a.unite ?? "carton", unit_weight_kg: a.poids_unitaire_kg ?? null,
        default_price_xof: a.prix_defaut_fcfa ?? null, lead_time_days: a.delai_reappro_jours ?? 45,
      }).select("sku,name").single()))();
    }
    case "completer_lot":
      return call("update_lot_info", {
        p_product: a.produit, p_lot_number: a.numero_lot, p_expiry_date: a.date_expiration,
        p_cost_unit: a.cout_unitaire, p_cost_currency: a.devise ? String(a.devise).toUpperCase() : undefined,
        p_fx_rate_to_xof: a.taux_change_xof,
      });
    case "deplacer_lot":
      return call("move_lot", { p_product: a.produit, p_lot_number: a.numero_lot, p_room: a.chambre, p_depot: a.entrepot });
  }
  throw new Error(`Outil inconnu : ${name}`);
}

export function describeResult(name: string, r: Args): string {
  switch (name) {
    case "vente":
      return ((r.invoices ?? []).length > 1 ? `✅ ${r.invoices.length} factures pour ${r.client}, stock mis à jour.\n` + r.invoices.map((f: Args) => `${f.company} : ${f.invoice_number}, ${fcfa(f.total_xof)}`).join("\n")
        : `✅ Facture ${r.invoice_number} : ${fcfa(r.total_xof)} pour ${r.client}, stock mis à jour.`) + (r.to_company ? `\nLa marchandise est maintenant dans le stock de ${r.to_company}.` : "") +
        (!r.paiement ? "" : r.paiement.erreur ? `\n⚠️ Le paiement n’est pas enregistré : ${r.paiement.erreur}. Ajoute-le depuis la facture.`
          : `\n${fcfa(r.paiement.paid_xof)} encaissés, ${Number(r.paiement.balance_xof) > 0 ? `reste ${fcfa(r.paiement.balance_xof)}` : "facture payée"}.`);
    case "sortie_vente":
      return `✅ Sortie enregistrée. Facture ${r.invoice_number} : ${fcfa(r.total_xof)} pour ${r.client}.\n` +
        `Lots prélevés : ${(r.picks ?? []).map((p: Args) => `${p.lot_number} (${qty(p.qty)})`).join(", ")}`;
    case "encaissement_client":
      return `✅ ${fcfa(r.amount_xof)} encaissés pour ${r.client}${r.company ? ` chez ${r.company}` : ""}. Reste dû : ${fcfa(r.remaining_balance_xof)}.`;
    case "encaissement_facture":
      return `✅ Facture ${r.invoice_number} : payé ${fcfa(r.paid_xof)}, reste ${fcfa(r.balance_xof)} (${r.status}).`;
    case "reception_lot":
      return `✅ Lot ${r.lot_number} reçu${r.company ? ` pour ${r.company}` : ""} : ${qty(r.quantity)} × ${r.product} à ${r.depot}${r.room ? `, chambre ${r.room}` : ""}.`;
    case "transfert":
      return `✅ Transfert ${r.from} → ${r.to} : ${qty(r.quantity)} × ${r.product}.`;
    case "inventaire":
      return r.delta == 0 ? "✅ Aucun écart." :
        `✅ ${r.product} lot ${r.lot_number} : ${qty(r.previous)} → ${qty(r.counted)} (impact ${fcfa(r.value_impact_xof)}).`;
    case "creer_client":
      return `✅ Client ${r.name} créé.`;
    case "louer_chambre":
      return `✅ Chambre ${r.room} louée à ${r.client}.` +
        ((r.invoices ?? [])[0] ? ` Facture ${r.invoices[0].invoice_number} : ${fcfa(r.invoices[0].total_xof)}.` : "");
    case "deplacer_lot":
      return `✅ Lot ${r.lot_number} rangé dans ${r.room}.`;
    case "creer_produit":
      return `✅ Produit ${r.name} (${r.sku}) ajouté au catalogue.`;
    case "completer_lot":
      return `✅ Lot complété.`;
  }
  return "✅ Fait.";
}

// deno-lint-ignore no-explicit-any
function unwrap<T>(res: { data: T; error: any }): T {
  if (res.error) throw new Error(res.error.message ?? String(res.error));
  return res.data;
}

function stripUndefined(o: Args): Args {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ""));
}

/** Une opération qui dépend de la société, sans qu'elle soit dite : la question à poser, avec ses réponses à toucher. */
export async function demanderSociete(db: SupabaseClient, ops: { tool: string; args: Args }[], societes: { code: string }[]): Promise<{ question: string; choix: string[] } | undefined> {
  if (societes.length < 2) return undefined;
  const codes = societes.map((s) => s.code);
  for (const { tool, args } of ops) {
    if (args.societe) continue;
    if (tool === "reception_lot") return { question: "Ce lot appartient à quelle société ?", choix: codes };
    if (tool === "louer_chambre") return { question: "Quelle société facture cette location ?", choix: codes };
    if (tool === "encaissement_client" && args.client) {
      const { data } = await db.from("v_client_balances").select("client_name,companies").ilike("client_name", String(args.client).trim().replace(/[%_\\]/g, "_")).limit(2);
      const dus = data?.length === 1 ? ((data[0].companies ?? []) as Args[]).filter((x) => Number(x.balance_xof) > 0) : [];
      if (dus.length > 1) return { question: `${args.client} doit à ${dus.map((x) => `${x.code} (${fcfa(x.balance_xof)})`).join(" et ")}. Quelle société a reçu les ${fcfa(args.montant_fcfa)} ?`, choix: dus.map((x) => String(x.code)) };
    }
    if (tool === "transfert" && args.produit) {
      const { data } = await db.from("v_stock_lots").select("company,sku,product_name,depot_code,depot_name").is("owner_client_id", null).limit(1000);
      const p = plat(args.produit), d = plat(args.depot_depart), ici = ((data ?? []) as Args[]).filter((x) => plat(x.sku) === p || plat(x.product_name) === p).filter((x) => plat(x.depot_code) === d || plat(x.depot_name).includes(d));
      const chez = [...new Set(ici.map((x) => String(x.company)))];
      if (chez.length > 1) return { question: `${ici[0].product_name} : le stock de quelle société ?`, choix: chez };
    }
  }
  return undefined;
}

// ─── Vérification avant de proposer une écriture ─────────────────────────────
// Évite de proposer une opération vouée à l'échec (chambre ou produit inventés) :
// l'erreur est renvoyée au modèle, qui corrige ou pose la question.
export async function checkOps(db: SupabaseClient, ops: { tool: string; args: Args }[]): Promise<string[]> {
  const problems: string[] = [];
  const created = new Set(ops.filter((o) => o.tool === "creer_produit")
    .flatMap((o) => [String(o.args.sku ?? "").toLowerCase(), String(o.args.nom ?? "").toLowerCase()]));
  let rooms: { depot_code: string; depot_name: string; room_code: string; room_name: string; status: string; categories: string[] | null; fill_pct: number | null }[] | null = null;
  let products: { sku: string; name: string }[] | null = null;
  const low = (x: unknown) => String(x ?? "").trim().toLowerCase();
  for (const [i, o] of ops.entries()) {
    const n = ops.length > 1 ? `Opération ${i + 1} : ` : "";
    const room = o.args.chambre ?? o.args.chambre_arrivee;
    if (room && ["reception_lot", "transfert", "deplacer_lot", "louer_chambre"].includes(o.tool)) {
      rooms ??= unwrap(await db.from("v_storage_rooms").select("depot_code,depot_name,room_code,room_name,status,categories,fill_pct")) as typeof rooms;
      const depot = low(o.tool === "transfert" ? o.args.depot_arrivee : (o.args.depot ?? o.args.entrepot));
      const match = rooms!.filter((r) => (low(r.room_code) === low(room) || low(r.room_name) === low(room)) &&
        (!depot || low(r.depot_code) === depot || low(r.depot_name).includes(depot)));
      if (match.length === 0) {
        problems.push(`${n}la chambre « ${room} » n'existe pas. Chambres disponibles : ` +
          rooms!.map((r) => `${r.room_code} « ${r.room_name} » (${r.depot_code}, ${r.status}${r.fill_pct != null ? `, ${r.fill_pct} %` : ""}${r.categories?.length ? `, ${r.categories.join("/")}` : ""})`).join(" ; ") +
          ". Choisis une chambre adaptée au produit et précise son entrepôt, ou demande à l'utilisateur.");
      } else if (match.length > 1) {
        problems.push(`${n}la chambre « ${room} » existe dans plusieurs entrepôts (${match.map((r) => r.depot_code).join(", ")}) : précise l'entrepôt.`);
      } else if (o.tool !== "transfert" && !o.args.depot && !o.args.entrepot) {
        // On complète l'entrepôt pour que la saisie soit sans ambiguïté
        if (o.tool === "louer_chambre") o.args.entrepot = match[0].depot_code; else o.args.depot = match[0].depot_code;
        o.args.chambre = match[0].room_code;
      }
    }
    if (o.args.produit && ["reception_lot", "transfert", "inventaire", "completer_lot", "deplacer_lot"].includes(o.tool) &&
      !created.has(low(o.args.produit))) {
      products ??= unwrap(await db.from("products").select("sku,name").eq("active", true)) as typeof products;
      const p = low(o.args.produit);
      const ok = products!.some((x) => low(x.sku) === p) || products!.filter((x) => low(x.name).includes(p)).length === 1;
      if (!ok) {
        const close = products!.filter((x) => p.split(/\s+/).some((w) => w.length > 3 && low(x.name).includes(w))).slice(0, 8);
        problems.push(`${n}produit « ${o.args.produit} » introuvable ou ambigu. ` +
          (close.length ? `Produits proches : ${close.map((x) => `${x.sku} (${x.name})`).join(", ")}. Utilise le SKU exact.` :
            "Propose de le créer avec creer_produit dans la même réponse."));
      }
    }
    // Le lot et sa quantité actuelle sont relus : une perte de 5 cartons ne doit jamais vider le lot
    if (o.tool === "inventaire" && o.args.produit) {
      const p = low(o.args.produit), depot = low(o.args.depot);
      const lots = ((unwrap(await db.from("v_stock_lots").select("sku,product_name,depot_code,lot_number,quantity").limit(500)) ?? []) as Args[])
        .filter((r) => low(r.sku) === p || low(r.product_name).includes(p));
      const vus = lots.filter((r) => low(r.lot_number) === low(o.args.numero_lot) && (!depot || low(r.depot_code) === depot || depot.includes(low(r.depot_code))));
      if (vus.length === 1) {
        o.args.depot = vus[0].depot_code; o.args.avant = Number(vus[0].quantity);
        if (o.args.perte && Number(o.args.quantite_comptee) >= o.args.avant) problems.push(`${n}quantite_comptee est ce qui RESTE : ${qty(o.args.avant)} en stock moins la perte.`);
      } else if (lots.length) problems.push(`${n}${vus.length ? "ce lot est dans plusieurs entrepôts, précise lequel" : `lot « ${o.args.numero_lot ?? ""} » introuvable`}. En stock : ${lots.slice(0, 12).map((r) => `lot ${r.lot_number} à ${r.depot_code}, ${qty(r.quantity)}`).join(" ; ")}. Si la personne n’a pas dit lequel et qu’il y en a plusieurs, demande-lui.`);
    }
    // Vente mêlée à d'autres opérations (créer le client puis vendre) : contrôlée ici. Seule, elle passe par preparerVentes.
    if (o.tool === "vente") {
      products ??= unwrap(await db.from("products").select("sku,name").eq("active", true)) as typeof products;
      const lines = (o.args.lignes ?? []) as Args[];
      if (!lines.length) problems.push(`${n}aucun produit dans la vente.`);
      for (const l of lines) {
        const p = trouver(l.produit, products!) ?? trouver(l.mots, products!);
        if (p) l.produit = p.sku;
        else if (!created.has(low(l.produit))) problems.push(`${n}produit « ${l.mots || l.produit} » introuvable ou ambigu : ${rapprocher(l.mots || l.produit, products!.map((x) => x.name)).choix.join(", ") || "demande lequel"}.`);
        if (!(Number(l.quantite) > 0)) problems.push(`${n}quantité manquante pour ${p?.name ?? l.produit}.`);
      }
      if (problems.length || !o.args.client) continue;
      const known = !ops.some((x) => x.tool === "creer_client" && plat(x.args.nom) === plat(o.args.client));
      const quote = async () => (await db.rpc("sale_quote", stripUndefined({ p_client: known ? o.args.client : undefined, p_depot: o.args.depot, p_company: o.args.societe,
        p_lines: lines.map((l) => stripUndefined({ product: l.produit, qty: l.quantite, price: l.prix_unitaire_fcfa, company: l.societe })) }))).data as Args | null;
      // Contrôle muet ou en panne : la base refusera de toute façon une vente interdite
      const q = await quote().catch(() => null);
      const why = [...((q?.lines ?? []) as Args[]).flatMap((l) => l.choices ? [`${l.product} est chez ${(l.choices as Args[]).map((c) => c.company).join(" et ")} : demande de quelle société, puis mets societe sur la ligne`] : []), ...((q?.lines ?? []) as Args[]).flatMap((l) => ((l.warnings ?? []) as string[]).map((w) => `${l.product} : ${w}`)),
        ...(q?.over_limit ? [q.balance == null ? "le crédit du client doit être validé par la direction" : `crédit du client dépassé (doit ${fcfa(q.balance)}, limite ${fcfa(q.credit_limit ?? 0)}, vente ${fcfa(q.total)})`] : [])];
      if (Number(o.args.paye_fcfa) < 0 && q?.total) o.args.paye_fcfa = Number(q.total);
      if (why.length) problems.push(`${n}${why.join(" ; ")}. Propose la vente seule, avec l’outil vente : la fiche dira quoi faire.`);
    }
  }
  return problems;
}
