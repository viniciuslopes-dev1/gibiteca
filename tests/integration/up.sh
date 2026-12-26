#!/usr/bin/env bash
# Sobe um Supabase local no Docker com o banco de antes mais as migrações novas, e um R2
# de mentira. Nada aqui toca no sistema real.
# Uso: tests/integration/up.sh && npm run test:integration
set -euo pipefail
repo=$(cd "$(dirname "$0")/../.." && pwd)
work=${HQ_STACK_DIR:-/tmp/hqverso-stack}
supabase=${SUPABASE_CLI:-npx --yes supabase@3.8.0}
mkdir -p "$work/supabase/migrations" && cd "$work"
cp "$repo/tests/integration/config.toml" supabase/config.toml
rm -rf supabase/migrations supabase/functions supabase/templates
mkdir -p supabase/migrations
cp "$repo/tests/integration/baseline.sql" supabase/migrations/20261220000000_baseline.sql
cp "$repo"/supabase/migrations/*.sql supabase/migrations/
cp -r "$repo/supabase/functions" "$repo/supabase/templates" supabase/
cp -r "$repo"/tests/integration/functions/* supabase/functions/
cat > supabase/functions/.env <<ENV
R2_ENDPOINT=http://172.17.0.1:59000
R2_ACCESS_KEY_ID=chave-de-teste
R2_SECRET_ACCESS_KEY=segredo-de-teste
R2_APP_ENDPOINT=http://172.17.0.1:59000
R2_APP_ACCESS_KEY_ID=chave-de-teste
R2_APP_SECRET_ACCESS_KEY=segredo-de-teste
ENV
[ -f r2.pid ] && kill "$(cat r2.pid)" 2>/dev/null || true
nohup node "$repo/tests/integration/fake-r2.mjs" > r2.log 2>&1 & echo $! > "$work/r2.pid"
$supabase start -x studio,imgproxy,logflare,vector,realtime,supavisor,postgres-meta > start.log 2>&1 || { tail -20 start.log; exit 1; }
$supabase db reset > reset.log 2>&1 || { tail -20 reset.log; exit 1; }
docker restart supabase_edge_runtime_hqverso >/dev/null
echo "pronto"
