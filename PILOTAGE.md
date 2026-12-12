# Pilotage

Accueil → Pilotage sur le hub Supabase. Appliquer la migration 20261212000019_pilot.sql après la 18 en préproduction. Tester avec un compte de chaque rôle avant mise en service. Sans migration, seul Pilotage est indisponible. Revenir au frontend précédent laisse le journal intact.

## Périmètre

- Le manager, la finance et les administrateurs actifs ont une vue de groupe. Les filtres de sociétés sont analytiques et ne cloisonnent pas les droits. Les stocks de tiers sont exclus. Les noms de sociétés restent déclaratifs.
- Finance et admin enregistrent la quantité attendue, le propriétaire, le payeur, les frais cumulés en FCFA et une référence de pièce. Les révisions sont conservées avec leur auteur. La référence ne prouve pas le paiement et ne crée aucun mouvement comptable.
- La vue est une photographie à l’ouverture ou à l’actualisation. Les recherches sélectionnent des lots entiers. Les paiements sont ventilés au prorata du montant des lignes par lot avec arrondi cumulatif. Les factures non équilibrées ne donnent pas lieu à une relance. Le formulaire d’encaissement existant applique la priorité aux anciennes factures du client.
- La marge utilise le coût actuel du lot majoré des frais par unité reçue. Le simulateur intègre la marge déjà réalisée sur les quantités vendues. Les pertes, corrections et sorties hors facture nécessitent une analyse manuelle. Pas de synchronisation bancaire ou de lecture automatique des e-mails.
- La vue charge tous les lots et leur historique en une requête. Mesurer le temps de réponse en préproduction avant extension à des volumes élevés.

## Vérification locale

```sh
npm ci
node --import tsx --test tests/pilot.test.ts
node tests/pilot-db.mjs
npm run lint
npm run build
```

Le test PGlite utilise une base éphémère et simule les rôles Supabase. Le point d’entrée demo.tsx utilise exclusivement des données fictives en mémoire et ne fait pas partie du parcours authentifié.
