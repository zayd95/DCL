# OURY – comparaison sur données fictives

## Mesure avec modèles réels

Le fichier [live-scenarios.json](live-scenarios.json) contient les 28 messages de la comparaison réelle, répartis entre dix conversations indépendantes. Le banc isolé se trouve sur la branche codex/oury-evaluation. Les commits instrumentés sont 0779dce (référence 085ef2a), 46e205a (d502242) et 5c85592 (69c315d). Le dernier ajustement local pour accepter « 10 revendus » avec le nombre et le qualificatif dans la même citation fait l’objet d’un test de régression distinct.

Chaque passage utilise le composant Assistant, un classeur synthétique, le même adaptateur fermé et Chromium. Les séries excel, rep, depot, reasoning et culture utilisent 390 × 844 tactile simulé. Les autres utilisent 1366 × 844. Les durées vont de l’envoi à l’apparition de la réponse terminée dans le navigateur du banc, hors délai de régulation entre tours. Compter aussi les erreurs et refus immédiats. Un seul passage par version ne suffit pas à mesurer la variabilité. La référence a rencontré une limitation de débit sur la correction en lettres. Les passages suivants espacent les appels.

Pour juger la qualité, vérifier séparément les calculs, la provenance, la continuité du brouillon, les engagements futurs, le maintien du contexte, les hypothèses et les risques des conseils. Une réponse fluide qui perd le compte du commercial échoue. Une recommandation doit s’adapter à une rotation plus lente et distinguer encaissement et revente. La référence GPT-5.2 sans instructions métier sert de témoin qualitatif. Il reste à faire la comparaison aveugle avec le produit ChatGPT.

Conserver la préversion privée. Les mesures réelles ne couvrent ni le micro, ni un iPhone physique, ni la synchronisation distante, ni les droits de la base en production.

## Archive des tests simulés de d502242

**Décision proposée – maintien en préversion privée.** La fluidité, le raisonnement et la compréhension de formulations inédites restent à évaluer avec les modèles. Aucun changement de modèle. Aucun appel réussi aux services de génération dans cette campagne.

## Périmètre

La référence 64628958ff3582eb18555dd661f74c3d828e1eb1 reprend le chat de main 085ef2a6030759ccb5083e789af048f692fb4c95. Seuls le montage, l’accès aux données fictives et le contrôle d’accès de la branche de préversion diffèrent. Le candidat est le même composant Assistant modifié. Aucun code repris de la démo 88c863f. Les deux versions ont été montées hors de la navigation complète de DCL. L’adaptateur interdit les écritures et l’accès à Supabase. En préversion, seule la branche codex/oury-dialogue sous protection Vercel propose ce montage. Le paramètre ?depot active le profil magasinier fictif.

Modèles configurés dans le code examiné – openai/gpt-4.1-mini pour la compréhension, openai/gpt-5.2 pour la conversation, openai/gpt-5-mini en secours, outil perplexity_search, Gemini pour certains documents dans la fonction Supabase assistant. La voix directe utilise openai/gpt-realtime-mini et reste déconnectée dans la préversion. Les versions effectivement servies et le recours au secours n’ont pas été observés.

## Résultats

19 tours sur chacun des deux formats Chromium, par version. Les messages et le classeur sont identiques. Le test fournit des intentions compatibles avec le contrat de chaque version. Les réponses libres et les liens sont simulés. Chaque succès ci-dessous concerne l’interface et le traitement de l’intention fournie. La pertinence de cette intention en conditions réelles reste inconnue.

| Conversation | Référence | Candidat |
|---|---|---|
| Classeur, lots, Almadies 2, Foire | 4 refus locaux en mode Mon fichier avant toute interprétation | 4 appels au routeur simulé. Fichier 12 cartons puis 7 + 5. Depotek 23 ODS à ALMADIES 2 puis 41 BOXUS à FOIRE |
| Malick Test | Fiche du registre, 30 encore confiés | Calcul explicite 40 − 10 = 30 et fiche séparée. 200 000 F dus sur les reventes du registre fictif |
| Wave, interruption, billets, promesse | Correction possible avec la bonne intention. Demande de précision sur la promesse | 100 000 F Wave remplacés par 150 000 F espèces. Un seul brouillon, 50 000 F projetés après validation. Promesse sans effet |
| Formulations inédites en lettres | Conversion et correction réussies avec les champs imposés | Même résultat. Aucune mesure de compréhension sémantique |
| Financement ODS puis rotation ralentie | Historique transmis | Historique transmis. Argumentation et hypothèses non évaluées |
| Décision BCEAO | Lien simulé visible | Lien simulé visible. Requête reconstruite par vocabulaire public fermé, thème inconnu sans recherche. Fraîcheur et pertinence non évaluées |
| Magasinier et brouillons | Aucun montant exposé. Service de secours déconnecté | Refus explicite. Aucun appel au modèle. Aucun brouillon affiché après changement de rôle sur le même navigateur |
| Stock BOXUS à Foire | Service de secours déconnecté | 41 cartons rattachés au propriétaire vérifié du lot |

Durées locales du clic à la bulle ou à l’alerte, en ms. Sept conversations en parallèle, un passage de 19 tours par cellule. Le p95 par rang supérieur correspond ici au maximum. Les refus immédiats sont inclus. Les différences ne permettent pas de conclure sur la vitesse des modèles.

| Écran | Avant médiane / p95 | Après médiane / p95 |
|---|---:|---:|
| 390 × 844 tactile simulé | 162 / 490 | 168 / 415 |
| 1366 × 844 | 165 / 435 | 219 / 352 |

## Reproduction hors ligne

Installer les dépendances du dépôt avec npm ci. Utiliser Chromium et Playwright Python. Dans deux copies séparées, référence puis candidat, exécuter npm run build -- --mode oury-fixture. Servir les fichiers dist sur 127.0.0.1 aux ports 4011 pour la référence et 4010 pour le candidat. Depuis le candidat, lancer les commandes suivantes dans un dossier où déposer les captures, en ajustant le chemin du script si nécessaire.

```sh
for width in 390 1366; do
  for phase in before after; do
    python tests/oury/replay.py "$phase" "$width" > "$phase-$width.jsonl"
  done
done
node --import tsx --test --test-concurrency=3 --test-reporter=tap tests/*.test.ts
npm run lint
npm run build
```

Le test intercepte /api/interpret et bloque les requêtes externes. Les tests SQL lancent PGlite en mémoire. Aucun déploiement de schéma. Les tests de reconnaissance vocale injectent des transcriptions. Les tests locaux de stockage et de conflits ne prouvent pas la synchronisation entre appareils.

## Critères pour la prochaine mesure réelle

Rejouer scenarios.json sans réponses imposées, sur les deux versions protégées et avec les mêmes pièces fictives. Relever par tour le modèle effectivement servi, le premier texte visible, la réponse complète, les erreurs et la source choisie. Répéter à froid et à chaud. Séparer les tours interceptés sans modèle, les délais dépassés et les réponses réussies. Vérifier les liens publics et leurs dates. Contrôler les montants et le journal avant et après chaque tour. Pour la stratégie, évaluer séparément la recommandation, ses hypothèses, le coût et le risque d’au moins deux options, puis l’effet d’une rotation ralentie sur les échéances et la caisse. Comparer à l’aveugle à un échange ChatGPT obtenu sur le même cas. Ne pas valider en cas de fuite, d’écriture non confirmée ou de chiffre interne inventé.

Les batteries réelles, l’iPhone physique, le micro et deux sessions distantes restent à valider. Le jeu de données de préversion ne couvre ni les documents Gemini ni tous les outils de production. Seuls les inventaires tabulaires reconnus font l’objet du suivi par lot en mémoire. La consultation du stock refuse les résultats tronqués. Les sujets web hors vocabulaire public sont limités. La branche contient le banc d’essai et ne doit pas être fusionnée telle quelle.
