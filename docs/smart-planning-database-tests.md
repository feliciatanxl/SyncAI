# Smart Planning PostgreSQL tests

Three backend suites exercise Smart Planning against a real PostgreSQL database:

| Suite | What it covers |
|---|---|
| `server/test/duties.test.js`, *PostgreSQL duties persist, enforce team scope and protect against stale writes* | Team scope and authorisation, draft generation, stale detection, atomic and concurrent acceptance, travel persistence, splitting, carry-over, exceptions. From Phase 3D.2 Batch 2, five F-01 subtests check that recorded work keeps consuming the daily workload limit: regeneration, edits, cancellation, reassignment, Singapore midnight, every kind of block, racing progress and acceptance, and over-limit days. Each uses its own officers and December 2099 dates. From Phase 3D.2 Sub-batch 4A, five more subtests (`4A: …`) cover the shared manager-booking check:<ul><li>each reproduced invalid booking refused with its code (unavailable, lunch, outside hours, non-working day, daily limit, travel gap), the deadline or SLA rule, and recorded work;</li><li>travel buffers end to end;</li><li>edits that leave out only the booking's own reservation, and refused edits that change nothing;</li><li>reassignment against the receiving officer;</li><li>concurrency: two managers, a combined daily limit, booking against acceptance and against a preference change in both orders, reassignment against a direct booking, opposite reassignments without deadlock.</li></ul>From Phase 3D.2 Sub-batch 4B, six more subtests (`4B: …` and `F-11: …`, in the week of 28 Dec 2099) cover officer release and post-booking conflicts:<ul><li>release rules: other officers, recorded, started, repeated, split siblings kept, effort returned once, history row, stale draft;</li><li>field-visit release: legs dropped together, and refused with no change when another visit would lose its travel time;</li><li>defensive refusals for rows the API never creates, inserted with SQL (a fixed booking with a plan block, a field visit awaiting review);</li><li>post-booking conflicts named for the officer, the manager and a colleague, including a legacy booking inserted with SQL;</li><li>a draft made before a preference or exception change is stale, and the regenerated draft follows it;</li><li>concurrency: two releases, release against progress, a manager's edit, cancellation and draft acceptance in both orders, and release after reassignment.</li></ul>Before each block of subtests (4A and 4B) the test API is restarted, so they get their own allowance under the unchanged rate limit |
| `server/test/emailPlanning.test.js`, *email imports upgrade safely, require manager approval, deduplicate, and use existing scheduling* | Migrations 7 and 8 over existing data, email-import submission and idempotency, duplicate review, manager approval and rejection, backlog to draft to acceptance. From Sub-batch 4A: an approval over lunch is refused by the shared booking check and leaves the request pending, with no duty created |
| `server/test/emailPlanning.test.js`, *managers can reject any pending email request with a reason; the first decision is final* (Phase 3D.2 Batch 3) | General rejection (F-03), in its own random schema with the planning dates from `planAt()`:<ul><li>payload and reason validation;</li><li>401, 403 and a cross-team 404 identical to an unknown ID;</li><li>stored fields and database time;</li><li>late approval;</li><li>identical and conflicting retries;</li><li>queue, candidate and duplicates-endpoint exclusion;</li><li>replay of the same and a copied task;</li><li>officer status;</li><li>approval and rejection racing in both orders, and two identical rejections racing;</li><li>a forced failure that leaves the request pending;</li><li>persistence after re-migration;</li><li>no Microsoft, Outlook or AI call during decisions.</li></ul>The race subtests hold the row lock in a test transaction and release it once `pg_stat_activity` shows both requests waiting. This needs no extra privilege, because every connection uses the same database user |
| `server/test/emailIntake.test.js`, *synthetic Outlook intake preserves reported concerns and a pending receipt across API restart* | Email intake receipts across an API restart |

They create and drop schemas and tables, so they may only run against a **disposable, local** database. A shared guard, `server/test-support/databaseGuard.js`, enforces this before any connection is made.

## Running them locally

```bash
docker run -d --name syncai-test-pg -e POSTGRES_PASSWORD=test -e POSTGRES_DB=syncai_test \
  -p 127.0.0.1:55432:5432 postgres:16-alpine

cd server
SYNCAI_TEST_DATABASE_URL=postgres://postgres:test@localhost:55432/syncai_test \
SYNCAI_DB_TESTS_DISPOSABLE=true \
npm test
```

| Variable | Purpose |
|---|---|
| `SYNCAI_TEST_DATABASE_URL` | The disposable database. It is never taken from `DATABASE_URL`, `DATABASE_PUBLIC_URL` or `TEST_DATABASE_URL`. `emailIntake.test.js` also accepts `SYNCAI_EMAIL_INTAKE_TEST_DATABASE_URL`, which takes precedence |
| `SYNCAI_DB_TESTS_DISPOSABLE=true` | **Mandatory.** An explicit declaration that the database may be destroyed |
| `SYNCAI_REQUIRE_DB_TESTS=true` | Optional locally, set in CI. A missing URL then **fails** the suites instead of skipping them |

The Case Action Centre suites (teammate-owned) still read `TEST_DATABASE_URL` and keep their own checks. CI sets both variables to the same throwaway service database. The suites run one after another, and the Smart Planning suites work in random schemas that they drop afterwards.

## What the guard enforces

`testDatabaseTarget()` checks the configuration **without connecting**:

1. **Source.** The URL comes only from the variables above. There is no fallback to the application database.
2. **Declaration.** `SYNCAI_DB_TESTS_DISPOSABLE=true` must be set.
3. **No ambiguity.** `PGHOST`, `PGHOSTADDR`, `PGPORT`, `PGDATABASE`, `PGSERVICE` and `PGSERVICEFILE` must be unset, because node-postgres fills missing parameters from them. The URL must have no query string or fragment, because `?host=` overrides the host. Exactly one TCP host is allowed, with no Unix sockets.
4. **Host.** It must be loopback (`localhost`, `127.0.0.1` or `::1`, via the existing `databaseHost()` utility). Railway hosts (`*.railway.app`, `*.rlwy.net`, `*.railway.internal`) are refused explicitly.
5. **Credentials and name.** The URL must have an explicit user, password and one database. The name must contain `test` and must not be `postgres`, `railway` or a template database.
6. **Production comparison.** The target is compared with every `DATABASE_URL` and `DATABASE_PUBLIC_URL` found in the environment or in `server/.env`. That file is read in memory and never printed. The target is refused if it is the same endpoint after normalisation (loopback aliases, default port 5432, database name case), or if it uses the same user and password, which is what a local tunnel to Railway would need.

`openGuardedPool()` refuses to construct a pool unless steps 1–6 passed. It then runs **one read-only query** before any other SQL. The server must report the URL's database and user, and must not host a database named `railway`, which a tunnel or proxy to the shared Railway server would expose. On failure the pool is closed and the suite fails.

Unsafe configurations **fail**. They never skip. Error messages name only `host:port/database`, never passwords or full connection strings.

### Limitations

- **Loopback only.** A disposable database on another host, such as a docker-compose service name, is refused by design.
- **What the identity check can and cannot catch.** A local proxy to some other remote PostgreSQL that has no `railway` database, uses credentials that don't match any configured production URL, and has a database name containing `test` would pass. It would still need the explicit disposable declaration. A stronger option is a server-side marker (for example `COMMENT ON DATABASE syncai_test IS 'syncai:disposable'`) checked by the guard. It is not implemented, because it needs an extra setup step in CI and in every local container.

## Date independence

The email-planning suite schedules on a fixed far-future Wednesday (`PLAN_DAY = '2099-12-23'`, with times derived by `planAt()`). The past-period rule in production stays as it is. The synthetic email timestamps (`2026-12-14`) are left unchanged, because they are part of the approved fixture and its Graph version.

## Verification record (Phase 3D.2, Batch 1, 26 Dec 2026, local)

| Check | Result |
|---|---|
| `server/test/databaseGuard.test.js` (pure, no network) | 10/10 pass |
| Seven rejected configurations run against all three suites, with a local decoy server counting TCP connections. A positive control confirmed the decoy detects real attempts | All suites fail. 0 connection attempts. No password or URL in the output |
| Default run, no database variables | 103 tests: 100 pass, 0 fail. The six PostgreSQL suites skip with explicit reasons |
| Local CI-equivalent run (the CI variables, against a disposable Docker PostgreSQL on port 55432) | 152 tests: **152 pass, 0 fail, 0 skipped** |
| Email-planning suite with the clock shifted to 2026-12-20, 2026-12-26, 2030-06-15 and 2098-12-31 | 2/2 pass at every date |
| Phase 3D.2 Batch 2 (F-01): default run, no database variables | 115 tests: 112 pass, 0 fail, 3 skipped |
| Phase 3D.2 Batch 2 (F-01): local CI-equivalent run, fresh disposable Docker PostgreSQL on port 55432 | 169 tests: **169 pass, 0 fail, 0 skipped** |
| Phase 3D.2 Batch 3 (F-03): default run, no database variables | 119 tests: 115 pass, 0 fail, 4 skipped (the new PostgreSQL test joins the three database suites) |
| Phase 3D.2 Batch 3 (F-03): local CI-equivalent run, fresh disposable Docker PostgreSQL on port 55432 | 173 tests: **173 pass, 0 fail, 0 skipped** |
| Phase 3D.2 Batch 3 (F-03): ten server mutations, each run against the guarded database and then restored and hash-checked | All 10 caught by the new tests |
| Phase 3D.2 Sub-batch 4A: default run, no database variables | 125 tests: 121 pass, 0 fail, 4 skipped |
| Phase 3D.2 Sub-batch 4A: local CI-equivalent run, fresh disposable Docker PostgreSQL on port 55432 | 184 tests: **184 pass, 0 fail, 0 skipped** |
| Phase 3D.2 Sub-batch 4A: nine server mutations, each run against the guarded database and then restored and byte-compared | All 9 caught |
| Phase 3D.2 Sub-batch 4B: default run, no database variables | 134 tests: 130 pass, 0 fail, 4 skipped |
| Phase 3D.2 Sub-batch 4B: local CI-equivalent run, fresh disposable Docker PostgreSQL on port 55432 | 199 tests: **199 pass, 0 fail, 0 skipped** |
| Phase 3D.2 Sub-batch 4B: 34 server mutations (19 pure conflict rules; 13 release and store mutations against the guarded database; 2 route), each restored and byte-compared | All 34 caught. Two (a fixed booking, and review pending) first survived because no API path can reach those states. An SQL-fixture subtest now pins them |

The CI-equivalent runs were **local** runs. GitHub Actions has not run these changes.
