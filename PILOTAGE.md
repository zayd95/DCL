# Pilotage

Accueil → Pilotage sur le hub Supabase. Appliquer les migrations 20261212000019_pilot.sql puis 20261212000020_decisions.sql après la 18 en préproduction. Tester avec un compte de chaque rôle avant mise en service. Sans migration, seul Pilotage est indisponible. Revenir au frontend précédent laisse le journal intact.

## Périmètre

- Le manager, la finance et les administrateurs actifs ont une vue de groupe. Les filtres de sociétés sont analytiques et ne cloisonnent pas les droits. Les stocks de tiers sont exclus. Les noms de sociétés restent déclaratifs.
- Finance et admin enregistrent la quantité attendue, le propriétaire, le payeur, les frais cumulés en FCFA et une référence de pièce. Les révisions sont conservées avec leur auteur. La référence ne prouve pas le paiement et ne crée aucun mouvement comptable.
- La vue est une photographie à l’ouverture ou à l’actualisation. Les recherches sélectionnent des lots entiers. Les paiements sont ventilés au prorata du montant des lignes par lot avec arrondi cumulatif. Les factures non équilibrées ne donnent pas lieu à une relance. Le formulaire d’encaissement existant applique la priorité aux anciennes factures du client.
- La marge utilise le coût actuel du lot majoré des frais par unité reçue. Le simulateur intègre la marge déjà réalisée sur les quantités vendues. Les pertes, corrections et sorties hors facture nécessitent une analyse manuelle. Pas de synchronisation bancaire ou de lecture automatique des e-mails.
- La vue charge tous les lots et leur historique en une requête. Mesurer le temps de réponse en préproduction avant extension à des volumes élevés.

## Vérification locale

```sh
npm ci
node --import tsx --test tests/*.test.ts
node tests/pilot-db.mjs
npm run lint
npm run build
```

Le test PGlite utilise une base éphémère et simule les rôles Supabase. Le point d’entrée demo.tsx utilise exclusivement des données fictives en mémoire et ne fait pas partie du parcours authentifié.

## Plan du jour

Le moteur recalcule les priorités sur la sélection. Aucune écriture, notification ou relance automatique. La date suit Dakar (UTC). Actualiser avant une décision.

- Dès le jour de DLC, isoler le lot. Pour les 15 prochains jours, le rythme cible est le stock divisé par les jours restants, arrondi à l’unité supérieure. Une incohérence de stock, de réception, de paiement ou un coût incomplet suspend la suggestion commerciale.
- Les urgences à trois jours et les paiements à rapprocher précèdent les autres contrôles de quantité. Viennent ensuite les échéances dépassées et les autres DLC proches, les ventes à perte, les payeurs distincts et les dossiers à chiffrer. Les montants servent au tri à priorité égale et ne se cumulent pas entre catégories.
- L’acheteur proposé est celui qui a acheté le plus d’unités sur les factures soldées émises depuis J−90, même produit, même unité et même propriétaire déclaré, même hors filtre. Les clients inactifs, ambigus ou avec un retard ou une incohérence sur une facture active sont écartés. La demande future et la solvabilité ne sont pas garanties.
- Les échéances de ce jour à J+7 inclus sont les soldes affectés aux lots rapprochés. Un montant partiel exclut les lots au règlement incertain. Il ne prédit pas le montant qui sera encaissé.
- L’écart sous le coût est calculé par couple facture et lot, avant compensation entre factures. Des tarifs différents dans ce même couple se compensent. Les coûts intersociétés sont des estimations à vérifier sur pièces.
