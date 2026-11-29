# Benchmark du catalogue

Sur cet essai local, la réponse pré-sérialisée a consommé **30 % de temps CPU en moins par tranche de 1 000 requêtes**, en comparant les médianes des trois mesures de chaque mode.

| Mesure | JSON sérialisé à chaque réponse | JSON pré-sérialisé | Variation |
| --- | ---: | ---: | ---: |
| Débit médian | 2 813 req/s | 3 046 req/s | +8 % |
| Médiane des p95 client | 8,12 ms | 7,42 ms | −9 % |
| Temps CPU médian du serveur pour 1 000 requêtes | 352,2 ms | 247,3 ms | −30 % |
| Erreurs pendant les trois fenêtres | 0 | 0 | — |

La mesure a été réalisée le 29 novembre 2026 sur Windows, avec Node.js 24.16.0, un Intel Core Ultra 5 135U et 14 processeurs logiques. Le client et le serveur tournaient dans des processus distincts sur le même poste. Chaque essai utilise 16 connexions persistantes concurrentes, 1,5 s d’échauffement et 4 s de mesure. Toutes les requêtes récupèrent la réponse complète de 250 produits. Le CPU couvre le processus serveur. Le p95 est calculé pour chaque essai, puis résumé par la médiane de ces p95.

Le débit a varié d’un essai à l’autre. Le premier essai du mode de référence a atteint 3 926 req/s, au-dessus des trois essais du mode pré-sérialisé. Ces mesures décrivent ce poste et ce scénario court. Pour estimer la capacité d’un environnement cible, il faut mesurer avec sa propre charge et ses limites de ressources.

Reproduis la mesure avec `npm run benchmark`. Les valeurs des six essais figurent dans les [données brutes](benchmark-windows.json).
