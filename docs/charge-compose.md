# Résultat k6 sous Docker Compose

Exécution locale du 29 novembre 2026 sous Docker Desktop pour Windows. La commande `docker compose run --rm k6` a testé le service `api` depuis le réseau Compose pendant 30 secondes.

| Mesure | Résultat | Seuil |
| --- | ---: | ---: |
| Requêtes effectuées | 3 001 | Cible de 100 req/s |
| Latence HTTP p95 | 1,77 ms | < 150 ms |
| Requêtes HTTP échouées | 0 % | < 1 % |
| Vérifications HTTP 200 et ETag réussies | 100 % | > 99 % |
| Itérations abandonnées | 0 | = 0 |

k6 a retourné le code 0. Cette mesure correspond au scénario local à débit imposé. Le [benchmark avant/après](benchmark.md) utilise des connexions concurrentes et une autre méthode de calcul.
