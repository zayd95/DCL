# Répétition locale de la mise à niveau Depotek

La commande `node --import tsx tests/upgrade-rehearsal.test.ts` utilise uniquement PGlite et des profils fictifs. Les scripts du dossier proposals ne sont pas des migrations automatiques.

## État de départ

Le dernier contrôle Supabase en lecture seule a trouvé un historique arrêté à 20261212000022 et une table oury_memory déjà présente. Le test reconstruit cet état avec le schéma local jusqu'à 022 et une seule création de la table de 023. Il ne reproduit pas l'historique distant complet. Ne pas relancer 023 sur cette table. Le mode direction empêche l'activation d'un magasinier. La configuration dépôt utilisée pour les tests existe uniquement dans une transaction jetable.

## Contrôles

- Préparer un dossier fictif de 75 000 F dont 5 000 F encaissés et un brouillon privé. Contrôler qu'un deuxième membre de direction ne lit pas ce brouillon.
- Annuler la transaction des scripts 024 à 026 et de document_receipt.sql, puis vérifier les soldes et le brouillon. Rejouer et valider localement. Renvoyer le même document de 98 cartons. Restaurer les images PGlite avant et après, puis renvoyer le document sans doubler le stock.
- Après le filtrage de sale_quote par 025, vérifier séparément les refus de vente pour dépassement du plafond et vente sous le coût. Avant sale_error_privacy.sql les erreurs révèlent respectivement l'encours et le coût.
- Après la proposition, les deux chemins create_sale et confirm_operation_once renvoient un refus générique au magasinier. Les contrôles de gestion restent en place. Vérifier la vente autorisée, le refus de dérogation et la conservation des détails pour la direction.

## Limites et arrêt avant production

Le test simule les identités PostgreSQL. Il ne certifie pas Supabase Auth, PostgREST, les requêtes concurrentes ni la restauration d'une sauvegarde hébergée. La proposition masque aussi les autres exceptions métier P0001 au magasinier. Elle doit être relue avant adoption. Ne pas désactiver le binôme de direction en production. L'ancienne application doit pouvoir lire le schéma étendu sans annuler les écritures récentes. Ne jamais restaurer une image antérieure par-dessus des ventes postérieures.

Avant toute intervention réelle, rapprocher le schéma et l'historique, valider les permissions et les fonctions sur une base de recette distincte, tester la sauvegarde et le retour arrière hébergés et obtenir un accord explicite. Aucune migration appliquée ne doit être modifiée.
