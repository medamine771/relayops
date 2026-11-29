#!/usr/bin/env bash
set -euo pipefail

context="${1:-kind-relayops}"
if [[ "$context" != kind-* ]]; then
  echo 'Ce scénario doit cibler un cluster kind.' >&2
  exit 1
fi

k=(kubectl --context "$context" --namespace relayops)
deployment=deployment/api
app='app=relayops-api'

# Exécute la requête depuis un pod pour passer par le Service et son DNS.
check_version() {
  "${k[@]}" exec "$deployment" -- node -e '
    const assert = require("node:assert/strict");
    const origin = "http://api:8080";
    (async () => {
      const response = await fetch(origin + "/version", { signal: AbortSignal.timeout(3000) });
      assert.equal(response.status, 200);
      const body = await response.json();
      assert.equal(body.version, process.argv[1]);
      const catalog = await fetch(origin + "/v1/catalog", { signal: AbortSignal.timeout(3000) });
      assert.equal(catalog.status, 200);
      assert.equal((await catalog.json()).items.length, 250);
      console.log(JSON.stringify(body));
    })().catch(error => { console.error(error.message); process.exitCode = 1; });
  ' "$1"
}

"${k[@]}" rollout status "$deployment" --timeout=90s
check_version demo-v1
"${k[@]}" set image "$deployment" api=relayops:demo-v2
"${k[@]}" rollout status "$deployment" --timeout=90s
check_version demo-v2

# Avec imagePullPolicy Never, l'image absente empêche le nouveau pod de démarrer.
revision=$("${k[@]}" get "$deployment" -o jsonpath='{.metadata.annotations.deployment\.kubernetes\.io/revision}')
restore=1
recover() {
  status=$?
  if [[ "$restore" == 1 ]]; then
    "${k[@]}" rollout undo "$deployment" --to-revision="$revision" || true
  fi
  exit "$status"
}
trap recover EXIT
"${k[@]}" set image "$deployment" api=relayops:missing-demo-image
"${k[@]}" wait "$deployment" --for=condition=Progressing=False --timeout=75s
reason=$("${k[@]}" get "$deployment" -o jsonpath='{.status.conditions[?(@.type=="Progressing")].reason}')
[[ "$reason" == ProgressDeadlineExceeded ]]
available=$("${k[@]}" get "$deployment" -o jsonpath='{.status.availableReplicas}')
[[ "$available" == 2 ]]
check_version demo-v2

"${k[@]}" rollout undo "$deployment" --to-revision="$revision"
"${k[@]}" rollout status "$deployment" --timeout=90s
check_version demo-v2
restore=0
"${k[@]}" get pods -l "$app"
