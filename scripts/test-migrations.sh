#!/bin/sh
# Run only against a disposable DB: this bootstraps Auth and Storage test stubs.
set -eu
cd "$(dirname "$0")/.."
psql -X -v ON_ERROR_STOP=1 -f scripts/test-db-bootstrap.sql
for migration in supabase/migrations/*.sql; do
  printf 'Applying %s\n' "$migration"
  psql -X -v ON_ERROR_STOP=1 -f "$migration" >/dev/null
done
psql -X -v ON_ERROR_STOP=1 -f scripts/test-integrity.sql
psql -X -v ON_ERROR_STOP=1 -f scripts/test-library.sql
