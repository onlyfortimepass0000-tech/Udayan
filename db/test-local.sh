#!/usr/bin/env bash
# Rebuilds the udayan schema in a throwaway local database and runs db/test.sql.
set -euo pipefail
cd "$(dirname "$0")/.."
DB="${UDAYAN_TEST_DB:-udayan_dev}"
psql -v ON_ERROR_STOP=1 -q -d "$DB" -c "drop schema if exists udayan cascade;" \
  -c "do \$\$ begin if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if; if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if; end \$\$;"
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f db/01_schema.sql
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f db/02_functions.sql
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f db/03_verify_games.sql
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f db/04_interests_people.sql
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f db/05_admin_feedback.sql
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f db/06_class_sync.sql
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f db/07_events_pipeline.sql
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f db/08_welcome_feedback_event_attendance.sql
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f db/09_membership_loyalty.sql
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f db/test.sql 2>&1 | sed -e 's/^psql:db\/test.sql:[0-9]*: //'
bash dev/reset-db.sh
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f db/test_04.sql 2>&1 | sed -e 's/^psql:db\/test_04.sql:[0-9]*: //'
bash dev/reset-db.sh
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f db/test_05.sql 2>&1 | sed -e "s/^psql:db\/test_05.sql:[0-9]*: //"
bash dev/reset-db.sh
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f db/test_06.sql 2>&1 | sed -e "s/^psql:db\/test_06.sql:[0-9]*: //"
bash dev/reset-db.sh
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f db/test_08.sql 2>&1 | sed -e "s/^psql:db\/test_08.sql:[0-9]*: //"
bash dev/reset-db.sh
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f db/test_09.sql 2>&1 | sed -e "s/^psql:db\/test_09.sql:[0-9]*: //"
bash dev/reset-db.sh
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f db/test_15.sql 2>&1 | sed -e "s/^psql:db\/test_15.sql:[0-9]*: //"
