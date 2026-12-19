#!/bin/sh
# Compila la web y la sirve con `next start` en http://localhost:3000 (sustituye a `npx serve out`).
# Las pruebas de tools/*.mjs y de Playwright usan este servidor.
#   sh tools/serve.sh                      → proveedores reales (según .env.local; WHMCS solo lectura)
#   USE_MOCK_PROVIDERS=true sh tools/serve.sh → todo simulado (demo: demo@cloudin.test / Cloudin-Demo-2026)
#   SKIP_BUILD=1 sh tools/serve.sh         → sin recompilar
set -e
cd "$(dirname "$0")/.."
if [ -z "$SKIP_BUILD" ]; then npm run build; fi
exec npx next start -p "${PORT:-3000}"
