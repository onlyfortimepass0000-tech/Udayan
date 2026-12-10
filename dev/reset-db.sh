#!/usr/bin/env bash
# Fresh local database for dev / e2e (no test data).
set -euo pipefail
cd "$(dirname "$0")/.."
DB="${UDAYAN_DB:-udayan_dev}"
psql -v ON_ERROR_STOP=1 -q -d "$DB" -c "drop schema if exists udayan cascade;" \
  -c "do \$\$ begin if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if; if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if; end \$\$;" 2>/dev/null
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f db/01_schema.sql
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f db/02_functions.sql
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f db/03_verify_games.sql
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f db/04_interests_people.sql
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f db/05_admin_feedback.sql
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f db/06_class_sync.sql
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f db/07_events_pipeline.sql
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f db/08_welcome_feedback_event_attendance.sql
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f db/09_membership_loyalty.sql
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f db/10_retire_coin_rewards.sql
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f db/11_cleanup_removed_features.sql
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f db/12_indexes.sql
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f db/13_attendance_confirm.sql
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f db/14_contacts_edit.sql
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f db/15_referrals_coins.sql
