# RelayOps

RelayOps est un projet de portfolio DevOps qui met en service une API de catalogue, mesure son coût sous charge et vérifie la récupération d’un déploiement Kubernetes raté.

L’API sert 250 produits fictifs. Elle propose deux modes qui renvoient le même JSON. Le mode `baseline` sérialise le catalogue à chaque réponse complète. Le mode `cached` prépare la réponse une fois au démarrage. Les deux modes acceptent `If-None-Match` et renvoient un `304` sans corps si le contenu est inchangé.

```mermaid
flowchart LR
    Client --> API["API Node.js"]
    k6 --> API
    Prometheus -->|"/metrics"| API
    Grafana --> Prometheus
    CI["GitHub Actions"] -->|Tests et seuils| Compose["Docker Compose"]
    CI -->|Déploiement et rollback| Kind["Kubernetes kind"]
    CI -->|Sur tag après validation| GHCR["GitHub Container Registry"]
```

## Lancer l’API en deux minutes

Prérequis pour ce premier parcours. Node.js 24 et npm. Exécute les commandes depuis le dossier `relayops`.

```powershell
npm test
npm start
```

Dans un deuxième terminal PowerShell, vérifie l’API puis teste la validation du cache HTTP.

```powershell
Invoke-RestMethod http://127.0.0.1:8080/readyz
curl.exe -i http://127.0.0.1:8080/version
$r = Invoke-WebRequest http://127.0.0.1:8080/v1/catalog
$etag = $r.Headers.ETag[0]
curl.exe -s -o NUL -w "%{http_code}\n" -H "If-None-Match: $etag" http://127.0.0.1:8080/v1/catalog
```

La dernière commande doit afficher `304`. Les sondes `/healthz` et `/readyz` distinguent la santé du processus de sa capacité à recevoir du trafic. `/version` affiche la version embarquée et l’instance qui répond. `/metrics` expose des compteurs et un histogramme Prometheus avec des routes normalisées.

## Observabilité et test de charge

Arrête `npm start` avec Ctrl+C pour libérer le port 8080. Démarre le moteur Docker en mode conteneurs Linux puis lance la stack.

```powershell
docker compose up --build --wait
docker compose run --rm k6
```

| Service | Adresse |
| --- | --- |
| API | http://127.0.0.1:8080/v1/catalog |
| Cibles Prometheus | http://127.0.0.1:9090/targets |
| Tableau de bord Grafana | http://127.0.0.1:3000/d/relayops |

Grafana se provisionne automatiquement et ouvre le tableau de bord en lecture seule sur la boucle locale. Il affiche le débit, la latence serveur p95, la part de réponses 5xx et l’état de la collecte.

k6 vise **100 requêtes par seconde pendant 30 secondes**, avec p95 inférieur à **150 ms**, moins de **1 %** de requêtes échouées, plus de **99 %** de vérifications réussies et aucune itération abandonnée. Le p95 k6 mesure la réponse du point de vue du client. Le p95 Grafana mesure le traitement jusqu’à la fin de l’écriture côté serveur. [Résultat de la charge locale](docs/charge-compose.md) · [Documentation des seuils k6](https://grafana.com/docs/k6/latest/using-k6/thresholds/)

`docker compose logs api prometheus grafana` affiche les journaux. `docker compose down` arrête la stack et conserve ses volumes.

## Déploiement Kubernetes et exercice de rollback

Prérequis pour ce parcours. Docker avec conteneurs Linux, [kind](https://kind.sigs.k8s.io/docs/user/quick-start/) et un kubectl compatible. Les commandes ci-dessous créent un cluster local dédié. La CI utilise kind 0.33.0 et kubectl 1.36.0.

```powershell
kind create cluster --name relayops --wait 90s
docker build --build-arg APP_VERSION=demo-v1 -t relayops:demo-v1 .
docker build --build-arg APP_VERSION=demo-v2 -t relayops:demo-v2 .
docker tag relayops:demo-v1 relayops:local
kind load docker-image relayops:local relayops:demo-v1 relayops:demo-v2 --name relayops
kubectl --context kind-relayops apply -k k8s
kubectl --context kind-relayops -n relayops set image deployment/api api=relayops:demo-v1
kubectl --context kind-relayops -n relayops rollout status deployment/api --timeout=90s
```

Depuis Git Bash sous Windows ou Bash sous Linux, lance le scénario.

```bash
bash scripts/rollout-demo.sh
```

Le script vérifie la version v1 via le Service, déploie v2, puis configure une image absente. Il attend que Kubernetes signale `ProgressDeadlineExceeded`, vérifie que les deux réplicas v2 restent disponibles et revient à la révision stable. Une nouvelle requête au Service valide la récupération. Le déploiement utilise deux réplicas, des sondes, des limites CPU et mémoire et un conteneur non-root. [Guide Kubernetes sur les mises à jour et le rollback](https://kubernetes.io/docs/tasks/run-application/update-deployment-rolling/)

Ce scénario a été vérifié sur kind 0.33.0 et Kubernetes 1.37.0. Pour rejouer la démo, remets l’image sur `relayops:demo-v1` avec la commande `set image` ci-dessus. Une nouvelle application des manifestes revient à l’image `relayops:local` déclarée dans le dépôt.

Pour consulter le service depuis ton poste, arrête d’abord Compose si le port 8080 est occupé.

```powershell
kubectl --context kind-relayops -n relayops port-forward service/api 8080:8080
```

Le scénario utilise le DNS interne du Service pour ses vérifications. Le port-forward sert à inspecter un pod via le Service et s’arrête avec Ctrl+C. `kind delete cluster --name relayops` supprime le cluster de démonstration et ses ressources.

## Mise en ligne sur GitHub

Crée un dépôt vide avec ton compte puis exécute les commandes ci-dessous à la racine du projet. Remplace `TON-PSEUDO` et `relayops` selon le dépôt choisi.

```powershell
git init -b main
git add .
git commit -m "Initialise RelayOps"
git remote add origin https://github.com/TON-PSEUDO/relayops.git
git push -u origin main
```

Dans l’onglet **Actions**, ouvre le job de vérification et télécharge le rapport `k6`. Après succès sur `main`, pousse un tag de version pour déclencher le job facultatif de publication de l’image vérifiée dans GHCR. Il utilise le `GITHUB_TOKEN` de la pipeline avec une permission d’écriture limitée à ce job. [Guide GitHub de publication d’images](https://docs.github.com/en/actions/tutorials/publish-packages/publish-docker-images)

```powershell
git tag v1.0.0
git push origin v1.0.0
```

## Benchmark avant/après

```powershell
npm run benchmark
```

Le benchmark démarre des processus API distincts sur la boucle locale. Il effectue trois mesures par mode, avec 16 connexions concurrentes, un échauffement de 1,5 s et une fenêtre de 4 s par essai. Les requêtes récupèrent la réponse complète pour isoler le travail de sérialisation. Le script écrit les mesures brutes dans `reports/benchmark.json`. Le [rapport de référence](docs/benchmark.md) documente les résultats et leurs limites.

## Démo pour un entretien

1. Montre une exécution de la CI et ouvre le rapport k6.
2. Lance une charge et présente le p95 et le débit dans Grafana.
3. Lance le scénario Kubernetes et explique comment la readiness et `maxUnavailable: 0` maintiennent les réplicas stables pendant l’échec.
4. Compare les deux modes de l’API avec les mesures locales et explique pourquoi débit, p95 et CPU par requête peuvent évoluer différemment.

**Proposition pour le CV**

> RelayOps | Projet DevOps. Pipeline GitHub Actions pour une API conteneurisée, rollback Kubernetes vérifié sur deux réplicas, supervision Prometheus/Grafana et réduction de 30 % du temps CPU par requête lors d’un benchmark local.
