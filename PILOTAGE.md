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

## Comptes commerciaux ODS

Appliquer la migration 21 après les migrations 19 et 20 sur une copie de test. Le journal est réservé aux comptes actifs manager, finance et admin. Tester un cycle avec le responsable du dépôt avant activation réelle.

Dans Créances → Commerciaux, créer un compte par personne. Un plafond nul signifie sans limite. Reprendre une dette ou une avance initiale sur le compte vierge, sur justificatif. Ne pas reprendre une créance déjà présente dans les factures directes. Les cartons déjà confiés avant la mise en service nécessitent un rapprochement physique préalable.

- Sortie à crédit débite le commercial et réduit le stock du lot choisi.
- Dépôt-vente réduit le stock et suit les cartons au prix convenu, sans créance. La date sert au point sur les invendus. Déclarer ensuite les quantités vendues et leur échéance. Seule la revente crée la dette. Seuls les cartons contrôlés et réintégrables sont à saisir en retour.
- Un versement réduit les débits par ordre de saisie et le surplus reste en avance. Les avances d’un commercial ne compensent jamais les dettes d’un autre.
- Le plafond s’applique au solde signé augmenté de la valeur des cartons confiés. Chaque événement exige une référence distincte pour ce compte. Les actions sont atomiques et le compte est verrouillé avant écriture.
- Le Pilotage distingue stock au dépôt, stock confié et ventes. Les débits liés aux lots y apparaissent avec leurs règlements affectés. Les reports initiaux et avances libres ne sont pas des ventes. Le journal ne génère pas de facture client ni de mouvement dans les encaissements directs. Ne pas ressaisir la même opération dans les ventes directes.
- Le périmètre couvre les cartons propres du hub ODS, sans séparation juridique entre sociétés. Aucun envoi de message dédié, aucune intégration mail. Les automatismes existants sur les mouvements de stock restent applicables.

Avant production, vérifier notamment les restitutions comptables, la procédure de correction des pièces, les invendus endommagés et les performances sur historique long. Le journal est en ajout seul, sans annulation dans cette version.

## Direction et contrôle des encaissements

Après les migrations 19 à 22, le mode Direction reste désactivé tant que la table direction_pair est vide. L’activation privée se fait côté base, après vérification des deux identités dans Auth. Ne jamais publier leurs adresses dans le dépôt. Si un troisième profil est actif, interrompre l’activation pour examen sans désactiver qui que ce soit.

- Super Admin reprend les pouvoirs du profil admin et gère l’accès du CEO. Le CEO reprend les opérations du manager, y compris les ventes, les dérogations et le suivi commercial. Il dispose du contrôle des encaissements, sans gestion des utilisateurs. Les restrictions portent sur les comptes applicatifs, pas sur les opérateurs de la base.
- Dans Assistant, joindre un relevé et envoyer sans consigne. Les tableaux simples avec date, référence et crédit en FCFA sont lus localement. Les autres formats passent par le service IA habituel. Seul un résultat structuré valide déclenche la comparaison. Vérifier la lecture IA sur les originaux.
- Le contrôle compare chaque fichier au journal de tout le groupe entre le premier et le dernier crédit fourni (93 jours maximum). Les correspondances exigent une référence unique, la même date et le même montant. Les modes de règlement ne sont pas distingués. Les débits et les paiements sans référence commune côté journal restent hors périmètre. Le résultat du rapprochement reste dans la session.
- Ce contrôle compare les lignes fournies. Il ne certifie ni la compensation bancaire, ni l’exhaustivité du relevé. Il ne corrige aucune écriture. Les chèques restent comptés comme paiements dès saisie dans le journal actuel, en attendant le circuit de compensation.

## Ordre de mise en service

1. Super Admin seul. La migration 22 accepte désormais un propriétaire actif sans CEO. Laisser ceo_id vide jusqu’à vérification du second compte. Le script privé initial pour deux comptes ne doit pas servir au démarrage en solo.
2. Écrire « Audit » dans Assistant. Vérifier les chèques inscrits et les références manquantes ou répétées sur les 30 derniers jours, puis les soldes, retards, plafonds et invendus actuels. Traitement à la demande, sans envoi ni validation bancaire automatique.
3. Prochain lot à réaliser — cycle de compensation des chèques personnels et tiers. Ensuite, évaluation sur des scénarios anonymisés, prévisions de trésorerie et suivi des fournisseurs. Aucun accès Gmail dans l’application.

## Intelligence commerciale dans Assistant

Pour la direction, « Brief commercial » combine les trois plus gros retards, les trois plus gros volumes confiés à vérifier et jusqu’à trois pistes de vente directe. « À qui vendre du poulet ? » filtre les produits par texte. Priorité aux DLC les plus proches, une piste par société, produit et unité. Les achats soldés des 90 derniers jours servent à identifier le plus gros acheteur éligible en volume. Les noms de société reposent sur les déclarations de lot. Vérifier la demande et la compensation des chèques.

« Compte commercial Moussa » ou « Moussa veut 50 cartons à 15 000 F le carton » utilise le nom complet enregistré et le plafond du journal. La simulation porte sur le compte, sans réservation de stock ni validation de crédit. Ces requêtes reconnues sont calculées à la demande dans le navigateur et exclues de l’historique persistant et du contexte du modèle.

## Phase 1 · Assistant de direction

Dans Assistant, « Brief direction » lance trois calculs en lecture seule sur deux instantanés chargés en parallèle. Un échec de lecture est signalé, sans remplacer les données manquantes par des zéros. Les résultats restent hors de l’historique persistant du chat. Le classement porte sur le groupe. Le rattachement à une société dépend des revues de lots.

- « Réassort » cherche au moins trois jours d’achat soldés sur 180 jours, pour le même client, propriétaire, produit et unité. Il exclut les intervalles éloignés de plus de 50 % de la médiane arrondie, les cycles dépassés de plus d’un intervalle, les clients inéligibles et les produits sans stock vérifié. Horizon de sept jours. C’est une estimation à confirmer auprès du client.
- « Exposition commerciale » classe les soldes augmentés des cartons confiés au prix de sortie. Les avances sont déduites sur chaque compte, sans compensation entre commerciaux. Les chèques sont encore comptés à la saisie.
- « Marge et DLC » classe les lots en cartons à échéance dans les 30 jours selon la marge brute estimée au rythme quotidien nécessaire pour les écouler. Prix médian des ventes directes soldées du lot sur 90 jours, coût rendu avec frais déclarés. La demande réelle, les autres charges et la qualité du stock restent à vérifier.

### Lecture de documents

Joindre puis envoyer pour l’analyse habituelle. Les exports de crédits reconnus sont traités sur l’appareil, y compris les classeurs à plusieurs feuilles compatibles. Les autres fichiers peuvent être transmis au service IA existant. En cas de panne réseau sur les images et PDF, l’assistant tente une transcription locale si les ressources sont accessibles. Pour demander uniquement une transcription locale, joindre le fichier et écrire « OCR ». Le lecteur utilise le texte PDF, puis Tesseract français sur les pages sans texte exploitable. Maximum de 40 pages PDF par fichier, six scans par envoi et 12 000 caractères affichés. Aucun chiffre OCR ne valide un paiement.

Le chat accepte des formulations courantes en wolof ou mixtes (« Lan laa war a jaay tey ? », « Moussa dafa bëgg 50 karton ci 15 000 F »). Les calculs reconnus utilisent des règles et des libellés bilingues. Les autres demandes passent par le modèle configuré. La dictée dépend du navigateur. Les commandes ne déclenchent aucune relance externe.

### Phases suivantes

2. Validation métier sur corpus anonymisé de relevés et factures, mesure des erreurs OCR, essais avec des locuteurs wolof et mesure des délais réseau sur téléphones réels.
3. Cycle des chèques, rapprochement bidirectionnel par banque, prévision de trésorerie et comparaison des prévisions aux ventes effectivement réalisées.

## Phase 2 · Contrôle documentaire

Avec un profil de direction, joindre les pièces d’un même dossier puis écrire « Contrôle dossier ». Cette commande traite les documents sur l’appareil et n’appelle pas le modèle distant. Les règles sont déterministes et les cas de test sont fictifs. Aucun accès à une messagerie, aucune sauvegarde des pièces dans le dépôt, aucune écriture de paiement ou de stock. La lecture automatique habituelle sans cette commande conserve son fonctionnement distinct.

- Les factures d’import au format reconnu sont rapprochées par référence et conteneur, après vérification du calcul du solde en USD. Une divergence empêche de calculer un total fiable. Le solde imprimé peut déjà avoir été réglé.
- Proforma, connaissement, lettre d’engagement, facture, demande de tirage, traite et confirmation de règlement ont des rôles distincts. Une égalité de montants ne suffit pas pour attribuer une créance ou une livraison. Comparer manuellement sociétés, lots, bénéficiaire, dates, preuve d’aval et paiement final.
- Sur les états de mouvements compatibles, distinguer lignes de facturation et références FV. Sur un tableau de couverture compatible, recalculer la différence entre chiffre d’affaires HT et crédits commerciaux identifiés par période. Ce contrôle ne certifie pas l’exhaustivité des relevés.
- Les pièces inconnues restent à contrôler. Limites par pièce du dossier de dix fichiers maximum, six pages OCR, quarante pages PDF et cent mille caractères. Vérifier visuellement les résultats OCR, y compris les scans réorientés.
- Guides disponibles dans le chat en tapant « Cycle conteneur », « Contrôle traite », « Écart CA banque » ou « Rapprocher deux sociétés ».

La validation des soldes actuels, l’inventaire physique, les écritures en miroir et la compensation bancaire nécessitent des preuves complémentaires. Aucune connexion bancaire ou certification automatique.

### Contrôle sans pièce jointe

En direction, « Contrôle dossier » utilise les lots visibles de pilot_snapshot et les priorités de Pilotage. « Vérifie le lot L-01 » cible un lot. « Contrôle dossier ODS » recherche une correspondance exacte parmi propriétaire déclaré, fournisseur, facture fournisseur, lot et conteneur. Les montants portent sur les ventes de la sélection. Le solde global reste masqué si une affectation est incertaine. Les cartons encore confiés restent séparés des ventes. Aucun accès à Gmail ou à la banque, aucune écriture ni transmission au modèle distant. « Audit » reste le contrôle complémentaire des encaissements sur 30 jours et des comptes commerciaux.

### Direction · règles métier et simulations
« Règles métier » décrit les conventions de vente, de crédit, de retour et de caisse. « Simulations » donne les formulations disponibles. Ces réponses sont calculées localement, sans fichier, hors historique persistant, sans mouvement comptable.
- Versement partiel supposé confirmé. Exposition après sortie = solde signé + valeur confiée + prix × quantité − versement. Une dette existante déclenche un avertissement de suspension de crédit, indépendamment du plafond. Le plafond reste celui du registre. Cette alerte ne bloque pas les écritures dans les autres écrans. Sans compte unique, seul le calcul de la vente est présenté.
- Remise à quantité constante, transfert interne entre dépôts et comptage de caisse en espèces sont des simulations ponctuelles. Les ventes de caisse désignent ici les espèces reçues hors fonds initial. Les dépôts en banque sont retranchés une seule fois.
- « Capital conteneur ABC01 » lit les lots visibles de pilot_snapshot par référence exacte. Coût = somme des quantités reçues × prix de revient unitaire avant frais + frais affectés par lot. Ne saisir chaque frais commun qu’une seule fois après ventilation. Les règlements saisis incluent les chèques non vérifiés. Aucun solde bancaire déduit.

### Conversation et contrôle de fin de journée
Le micro ouvre une conversation tour par tour avec transcription française et lecture automatique du navigateur. Transcription finale uniquement. Carré ou « stop » pour quitter, « répète » pour relire. Retour en arrière-plan, refus d’accès, absence de parole, erreur ou proposition d’écriture interrompent la boucle. La confirmation reste tactile. Les pièces jointes précédentes ne sont pas retransmises par la voix. La reconnaissance dépend du navigateur et peut utiliser son service distant. Tester sur les téléphones cibles avant usage opérationnel.
- Direction · « Combien on a encaissé aujourd’hui ? », « Et hier ? », « Point dépôt ». Données de direction_receipts et operations_day, tous dépôts. Les mouvements de stock sont limités aux 500 derniers événements du journal, avec avertissement en cas de troncature.
- « Clôture de caisse » lance un rapprochement provisoire en quatre réponses. Compter toutes les caisses, saisir le fonds initial, les dépenses et les dépôts bancaires en espèces. « Corrige » reprend la réponse précédente. « Annule » abandonne le contrôle. Aucun enregistrement de clôture. Pas de rapprochement d’une seule caisse contre le total du groupe.
- « Moussa veut 50 cartons à 19500 », puis « Et s’il verse 500000 ? ». Simulation seulement. Les relances privées prises en charge restent dans le composant et sont exclues de l’historique envoyé au modèle. Les autres questions suivent le circuit habituel de l’assistant.

### OURY · accès vocal
Accueil → OURY ouvre le micro. Le lien /?oury ouvre le dialogue après connexion et attend un geste. La sphère interrompt la synthèse, le bouton micro suspend la conversation et la croix la ferme. Une demande d’écriture revient au chat pour décision. Le briefing « Fais-moi le point » et « Ensuite » utilisent les trois premières priorités de Pilotage pour la direction.
Les préférences et notes explicites restent dans le stockage local du navigateur, par profil. Les notes ne sont ni chiffrées par l’application, ni injectées dans le modèle, ni synchronisées. Ne pas utiliser sur un appareil partagé pour des secrets. « Retiens que… », « Mes notes », « Mes notes sur Foire », « Oublie la note 1 ». Les réglages demandent une langue au navigateur et au modèle. Les réponses des calculs locaux restent principalement en français. Les dictionnaires et voix disponibles dépendent du système. Pas de détection en arrière-plan.

#### Relance du micro
La transcription visible peut être envoyée en touchant la sphère ou la flèche. Sans résultat final, le brouillon reste à relire. Une fin de reconnaissance ou de synthèse manquante déclenche un contrôle de reprise. Le mode « Après relecture » dans les réglages vocaux attend toujours un envoi explicite puis un geste pour le tour suivant. « Écrire à OURY » permet de corriger le brouillon. Le contenu envoyé reste du texte transcrit, sans fichier audio joint.

### Poste de bureau

La même application DCL utilise une navigation de bureau à partir de 1024 px. La
navigation mobile, les comptes, les droits, les actes métier et la base restent
inchangés. L'accueil présente « À traiter » et l'activité du jour côte à côte,
avec accès au journal existant.

Le contrôle de caisse (manager, finance, admin) montre les versements saisis
par jour de Dakar, par mode et par facture. Il exclut les clients démo et les
factures annulées. Les espèces sont séparées des chèques, virements et autres
modes : un paiement saisi n'est pas une confirmation bancaire. Le formulaire
de versement reste celui de DCL.

Le rapprochement compare uniquement les recettes d'espèces vérifiées et les
encaissements espèces enregistrés. Il ne calcule pas un solde physique de tiroir,
ne mémorise pas le montant saisi et ne signe pas de clôture. La table des
versements ne porte pas de dépôt de caisse : ne pas attribuer ces montants à
FOIRE ou ALMADIES 2 à partir du dépôt d'une marchandise. Pour une clôture
persistante par dépôt, définir d'abord le circuit de caisse et son responsable,
puis ajouter l'affectation, les mouvements de caisse et le journal de validation.

### Vérification OURY avant un déchargement

`node --import tsx --test tests/oury-flow.test.ts` initialise les migrations
dans PostgreSQL embarqué et teste les 13 rapports et la simulation sur deux
conteneurs fictifs. Le scénario vérifie l'écart réception, le transfert entre
dépôts, les deux modes de paiement, le solde et l'absence d'écriture assistant.
Un magasinier ne doit pas pouvoir lire la caisse direction.

Le navigateur distingue « Direct » de la voix de l'appareil. Si le direct ou
l'autorisation du micro échoue, l'utilisateur doit choisir de relancer, de
passer à l'écrit ou d'activer la voix de l'appareil. Le micro ne repart pas
automatiquement dans un autre mode.

Pour valider la voix réelle avant mise en service, utiliser un environnement
isolé et un compte direction de test (CEO ou Super Admin). Sur téléphone et
ordinateur, dire le numéro d'un lot fictif, vérifier à l'écran et à l'oreille le
numéro et le nombre de cartons, relancer sur le dépôt, interrompre puis dire
« stop ». Valider français et wolof séparément. Le badge Direct et un test avec
un fournisseur simulé ne prouvent pas à eux seuls l'intelligibilité de l'appel.
Ne pas tester de saisie sur la base live depuis une préversion.

### OURY conversationnel — préversion direction

La branche `codex/oury-conversation` active la continuité de sujet dans le
chat OURY existant. En lecture seule : conteneur, lot et répartition par dépôt,
caisse (aujourd'hui/hier), priorités et journal. Deux références explicites
restent distinctes. Tester « Où en sont les conteneurs QAAB1234567 et
QAAB1234568 ? », « le premier », « et l'autre ? » avec des fiches fictives.
Un conteneur reçu dans DCL ne prouve pas la sortie du port.

Pour une formulation libre qui n'est ni une action ni un document, le
classificateur Vercel n'obtient que la question et une référence ciblée. Il
ne voit pas les résultats métier. DCL vérifie les références et répond
avec ses propres lectures. Une référence inventée est rejetée. La route
exige le rôle direction, reste limitée à cette préversion et n'écrit rien.
Une limite de temps et un repli conservent l'assistant existant.
La carte facture et la validation vocale réelle restent des chantiers distincts.

### Essai privé : factures dans OURY
La branche `codex/oury-factures` expose `?oury-factures` sur son déploiement
Vercel Preview. C'est le composant de conversation natif OURY, avec un
adaptateur de facturation fictif en mémoire : aucun client, stock ni document
de production n'est lu ou écrit. La route force aussi un endpoint Supabase
non routable et désactive la reprise de session. L'essai repart de zéro au
rechargement. Pour l'ouvrir en local : `npm run dev` puis `/?oury-factures`.

Essayez « Facture 100 cartons de viande hachée à Babacar au prix habituel »,
puis « Oui, 77 123 45 67, adresse : Dakar ». L'unique bouton Émettre simule
ensemble la création du client et de la facture. « Je veux le PDF » renvoie
le document exact sans mouvement, comme « PDF DEMO-2026-00012 ». Le PDF
porte un logo fictif et la mention Document non valable. Les règles de
validation et les fichiers de production n'ont pas été modifiés. Le passage
au stockage réel nécessitera une émission atomique sous les rôles existants,
avec idempotence, rapprochement des factures et identité émetteur vérifiée.

### Préversion : réception contrôlée de conteneurs
`?reception-essai` sur le déploiement réservé à `codex/reception-conteneurs`.
La page ouvre un PostgreSQL éphémère dans le navigateur (PGlite), initialise
des données fictives et appelle la même fonction SQL que celle du test
d'intégration. Aucun appel Supabase ni accès aux stocks réels. Recharger
efface les saisies de l'essai.

La migration 23 est un candidat **non appliqué en production** : une
réception finale par conteneur, plusieurs lignes carton possibles, dépôt,
B/L, prévu et compté par lot. L'unique confirmation enregistre la fiche
et les mouvements dans la même transaction. Une visite répétée de la
même fiche renvoie le reçu, sans mouvement ; une fiche différente pour
le même conteneur est refusée. Un lot à zéro est tracé sans entrée de
stock. La DLC est requise lorsque des cartons entrent en stock.
Les réceptions partielles, cartons rejetés, corrections d’une réception
validée et rapprochement d’anciennes entrées nécessitent un traitement
distinct. Avant mise en service, raccorder la fonction au formulaire
authentifié, contrôler les droits par dépôt, et empêcher un double
chemin d'entrée avec les anciennes saisies/imports pour les conteneurs
pris en charge. Ne jamais utiliser ce mode comme preuve de gate-out,
de dédouanement ou de paiement.
