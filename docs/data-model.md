# Data Model — Phase 1

Postgres 16. All Phase 1 tables. Later-phase tables are not created yet.

Related: `docs/superpowers/specs/2026-09-02-family-hub-design.md` §6

---

## 1. Conventions

| Convention | Rule |
| ---------- | ---- |
| Primary keys | `UUID`, generated application-side (UUIDv7 for time-ordered locality). |
| Money | `amount_minor BIGINT NOT NULL` + currency from the owning household. **Never `FLOAT`, `REAL`, or `DOUBLE PRECISION`.** COP has 0 minor units, so `amount_minor` holds whole pesos. |
| Money sign | `CHECK (amount_minor > 0)` everywhere. Direction lives in a kind column. |
| Financial dates | `DATE`. |
| Audit fields | `created_at`, `updated_at` as `TIMESTAMPTZ NOT NULL DEFAULT now()`. |
| Deletion | Hard delete with explicit `ON DELETE` behaviour. No soft-delete flags in Phase 1. |
| Tenancy | Every finance table carries `household_id` even when reachable through a join. Denormalized deliberately: it makes the scoping filter unmissable and indexable. |
| Naming | `snake_case`, plural tables, singular columns, `_id` suffix on FKs. |
| Enums | Postgres native `ENUM` types, mirrored as Python `StrEnum`. |

---

## 2. Enum types

```sql
CREATE TYPE member_role         AS ENUM ('admin','adult','teen','guest');
CREATE TYPE member_status       AS ENUM ('active','invited','inactive');
CREATE TYPE category_kind       AS ENUM ('income','expense');
CREATE TYPE transaction_kind    AS ENUM ('income','expense');
CREATE TYPE transaction_source  AS ENUM ('manual','contribution','household_expense');
CREATE TYPE savings_entry_kind  AS ENUM ('deposit','withdrawal');
CREATE TYPE debt_creditor_type  AS ENUM ('bank','family','addi','other');
CREATE TYPE debt_status         AS ENUM ('active','paid','cancelled');
CREATE TYPE credit_card_status  AS ENUM ('active','cancelled');
CREATE TYPE credit_card_minimum_method AS ENUM ('installments','percentage');
CREATE TYPE credit_card_purchase_kind  AS ENUM ('purchase','advance','charge','opening');
CREATE TYPE loan_status         AS ENUM ('pending','partially_paid','paid','cancelled');
CREATE TYPE visibility_module   AS ENUM ('income','expenses','savings','debts');
CREATE TYPE visibility_level    AS ENUM ('private','summary','public');
CREATE TYPE period_status       AS ENUM ('open','closed');
CREATE TYPE expense_funding     AS ENUM ('pot','member');
CREATE TYPE chore_frequency     AS ENUM ('daily','weekly','biweekly','monthly');
CREATE TYPE assignment_status   AS ENUM ('pending','done','skipped','reassigned');
CREATE TYPE gym_weight_unit     AS ENUM ('lb','kg');
CREATE TYPE gym_measure         AS ENUM ('reps','time');
CREATE TYPE gym_set_kind        AS ENUM ('warmup','working','drop');
CREATE TYPE travel_status       AS ENUM ('visited','wish','home');
CREATE TYPE list_kind           AS ENUM ('buy','watch','plain');
CREATE TYPE list_item_status    AS ENUM ('todo','doing','done');
CREATE TYPE list_item_priority  AS ENUM ('high','medium','low');
```

---

## 3. Entity relationships

```mermaid
erDiagram
    users ||--o{ household_members : "is"
    households ||--o{ household_members : "has"
    households ||--o{ invite_codes : "issues"
    households ||--o{ categories : "owns"
    household_members ||--o{ transactions : "owns"
    household_members ||--o{ savings_goals : "owns"
    household_members ||--o{ debts : "owes"
    household_members ||--o{ visibility_settings : "configures"
    categories ||--o{ transactions : "classifies"
    savings_goals ||--o{ savings_entries : "accumulates"
    debts ||--o{ debt_payments : "reduces"
    household_members ||--o{ member_loans : "lends"
    household_members ||--o{ member_loans : "borrows"
    member_loans ||--o{ member_loan_payments : "settles"
    households ||--o{ contribution_periods : "plans"
    contribution_periods ||--o{ contribution_pledges : "expects"
    contribution_periods ||--o{ contributions : "collects"
    contributions ||--|| transactions : "generates"
```

---

## 4. Identity and household

### `users`

| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | `UUID PK` | |
| `email` | `CITEXT NOT NULL UNIQUE` | Case-insensitive. |
| `password_hash` | `TEXT NOT NULL` | argon2id. |
| `display_name` | `TEXT NOT NULL` | |
| `photo_url` | `TEXT NULL` | |
| `birth_date` | `DATE NULL` | Age is **derived**, never stored (FR-M1-06). |
| `personal_hub_enabled` | `BOOLEAN NOT NULL DEFAULT true` | Everyone has the personal hub. `scripts/personal_hub.py` closes it for one person; no endpoint writes it. |
| `notice_emails_enabled` | `BOOLEAN NOT NULL DEFAULT false` | Whether to email this person their notices. Each one turns it on for themselves; the notices in the app do not depend on it. |
| `disabled_modules` | `TEXT[] NOT NULL DEFAULT '{}'` | The personal modules this person hides. Everything not named is on, so a new module needs no migration. The names live in `services/modules.py`. |
| `welcome` | `VARCHAR(10) NOT NULL DEFAULT 'pending'` | `pending` (new account), `offered` (already used the app when the welcome arrived) or `done`. |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | |

### `households`

| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | `UUID PK` | |
| `name` | `TEXT NOT NULL` | "Familia Hernández". |
| `currency` | `CHAR(3) NOT NULL DEFAULT 'COP'` | ISO 4217. |
| `timezone` | `TEXT NOT NULL DEFAULT 'America/Bogota'` | IANA. Period boundaries computed here. |
| `created_by` | `UUID NOT NULL REFERENCES users` | |
| `disabled_modules` | `TEXT[] NOT NULL DEFAULT '{}'` | The household's modules an administrator hides from everyone. |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | |

### `household_members`

| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | `UUID PK` | The member id used throughout finance tables. |
| `household_id` | `UUID NOT NULL REFERENCES households ON DELETE CASCADE` | |
| `user_id` | `UUID NOT NULL REFERENCES users ON DELETE RESTRICT` | `RESTRICT`: deleting a user must not silently erase a family's financial history. |
| `role` | `member_role NOT NULL` | |
| `relationship` | `TEXT NULL` | Free text: "Papá", "Mamá", "Hermano". |
| `status` | `member_status NOT NULL DEFAULT 'active'` | |
| `joined_at` | `TIMESTAMPTZ NOT NULL DEFAULT now()` | |

- `UNIQUE (household_id, user_id)`
- `UNIQUE (user_id) WHERE status <> 'inactive'` — one household at a time
  (FR-M1-02). The memberships of the ones left stay `inactive`.
- `joined_at` is set again on coming back: a person's own records always hang from
  the membership taken up last. `services/household_move.py` sorts every table into
  what goes along and what stays, and a test fails for a new table in neither.
- **INV-R-01 (at least one active admin) is enforced in the service layer**, in
  the same transaction as any role change or deactivation, using
  `SELECT ... FOR UPDATE` on the household row. A partial unique index cannot
  express "at least one".

### `invite_codes`

| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | `UUID PK` | |
| `household_id` | `UUID NOT NULL REFERENCES households ON DELETE CASCADE` | |
| `code` | `TEXT NOT NULL UNIQUE` | 8 chars, `ABCDEFGHJKMNPQRSTUVWXYZ23456789` — no `0 O 1 I L` (FR-M1-03). |
| `role_granted` | `member_role NOT NULL` | |
| `expires_at` | `TIMESTAMPTZ NOT NULL` | Default now + 7 days. |
| `max_uses` | `INT NOT NULL DEFAULT 1 CHECK (max_uses > 0)` | |
| `uses` | `INT NOT NULL DEFAULT 0 CHECK (uses >= 0 AND uses <= max_uses)` | |
| `revoked_at` | `TIMESTAMPTZ NULL` | |
| `created_by` | `UUID NOT NULL REFERENCES household_members` | |

Redemption increments `uses` under `SELECT ... FOR UPDATE`; the `CHECK` is the
backstop against a concurrent over-redemption.

### `refresh_tokens`

| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | `UUID PK` | |
| `user_id` | `UUID NOT NULL REFERENCES users ON DELETE CASCADE` | |
| `token_hash` | `TEXT NOT NULL UNIQUE` | SHA-256 of the token. The raw value is never stored. |
| `expires_at` | `TIMESTAMPTZ NOT NULL` | |
| `revoked_at` | `TIMESTAMPTZ NULL` | Set on rotation and when the session is closed. |
| `session_id` | `UUID NULL` | Shared by every token descended from one login. Empty on tokens older than migration `0031` until first renewed. |
| `rotated_at` | `TIMESTAMPTZ NULL` | First rotation only. Starts the 30 s grace period. |

### `password_reset_tokens`

One row per recovery link sent. Rows are kept after use: the limits of 3 links
per hour and 5 per day count them.

| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | `UUID PK` | |
| `user_id` | `UUID NOT NULL REFERENCES users ON DELETE CASCADE` | |
| `token_hash` | `TEXT NOT NULL UNIQUE` | SHA-256 of the token. The raw value only exists in the email. |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT now()` | |
| `expires_at` | `TIMESTAMPTZ NOT NULL` | 30 minutes after creation. |
| `used_at` | `TIMESTAMPTZ NULL` | Set when the link is used, and when a password change cancels it. |

Index `(user_id, created_at)`. Requesting and using a link both lock the
user's row first, as every password change does.

---

## 5. Personal finance

### `categories`

| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | `UUID PK` | |
| `household_id` | `UUID NOT NULL REFERENCES households ON DELETE CASCADE` | |
| `kind` | `category_kind NOT NULL` | |
| `name` | `TEXT NOT NULL` | |
| `icon` | `TEXT NULL` | |
| `is_system` | `BOOLEAN NOT NULL DEFAULT false` | System categories are never renamed, archived or deleted (FR-M2-02). |
| `archived_at` | `TIMESTAMPTZ NULL` | |

- `UNIQUE (household_id, kind, name)`
- Seeded per household on creation (FR-M2-01): income — Salario, Negocio,
  Regalos, Otros; expense — Transporte, Comida, Educación, Entretenimiento,
  Salud, Otros. Plus one system expense category **`Aporte al hogar`** used by
  FR-M4-05.

### `transactions`

| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | `UUID PK` | |
| `household_id` | `UUID NOT NULL REFERENCES households ON DELETE CASCADE` | |
| `member_id` | `UUID NOT NULL REFERENCES household_members ON DELETE RESTRICT` | The owner. |
| `kind` | `transaction_kind NOT NULL` | |
| `category_id` | `UUID NOT NULL REFERENCES categories ON DELETE RESTRICT` | |
| `amount_minor` | `BIGINT NOT NULL CHECK (amount_minor > 0)` | |
| `occurred_on` | `DATE NOT NULL` | |
| `note` | `TEXT NULL` | |
| `source` | `transaction_source NOT NULL DEFAULT 'manual'` | |
| `source_id` | `UUID NULL` | The `contributions.id` when `source = 'contribution'`. |
| `recurring_rule_id` | `UUID NULL REFERENCES recurring_rules ON DELETE SET NULL` | The rule it comes from. |
| `recurring_on` | `DATE NULL` | The date of the rule it stands for. It stays when `occurred_on` is edited and when the rule is deleted. |
| `plan_line_id` | `UUID NULL REFERENCES plan_lines ON DELETE SET NULL` | The line of the plan the owner chose. Private (§8D2). |
| `plan_month` | `DATE NULL`, first of a month | The month it counts in. Null means the one of its date. |
| `subcategory_id` | `UUID NULL REFERENCES subcategories ON DELETE SET NULL` | Private. |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | |

- `UNIQUE (recurring_rule_id, recurring_on)`: a rule never has two movements for
  the same date.
- `CHECK ((source = 'manual' AND source_id IS NULL) OR (source <> 'manual' AND source_id IS NOT NULL))`
- Rows with `source <> 'manual'` are **derived records**: the API rejects direct
  edit and delete with `409 derived_record` (FR-M2-05).
- Index: `(household_id, member_id, occurred_on DESC)` — the shape of every
  ledger and summary query.
- Index: `(household_id, member_id, kind, occurred_on)` — period totals.

### `recurring_rules`

What a member's recurring movement repeats, and when. Private to the member.

`id` · `household_id` · `member_id REFERENCES household_members ON DELETE CASCADE` ·
`kind transaction_kind NOT NULL` · `amount_minor BIGINT NOT NULL CHECK (> 0)` ·
`name VARCHAR(120) NULL` · `note TEXT NULL` · `payment_method NOT NULL` ·
`frequency NOT NULL CHECK (IN ('monthly', 'biweekly'))` · `starts_on DATE NOT NULL` ·
`next_on DATE NOT NULL CHECK (>= starts_on)` · `is_active BOOLEAN DEFAULT true` · audit.

`recurring_rule_categories` holds its categories: `(rule_id, category_id)` is the
key and `position` 0 is the primary one.

- **The day of `starts_on` is the one that repeats.** `monthly` is that day, or
  the last one of a shorter month: 31 Jan, 28 Feb, 31 Mar.
- **`biweekly` is two dates a month, not 14 days** (that is the chores'). A start
  from 1 to 15 repeats that day and 15 days later; from 16 to 30, that day and 15
  days before; the 31st, the 15th and the last day.
- **`next_on` is stored on purpose.** Derived from the movements, one that was
  deleted would come back.
- Recording a movement as `monthly` or `biweekly`, or saving one again as such,
  creates its rule in the same transaction, and that movement is its first. The
  next date is never in the past: gone months are not filled.
- Movements marked as recurring before this table existed have no rule and create
  nothing. `once` is not recurring: it is still stored, and never has a rule.

### `savings_goals`

`id` · `household_id` · `member_id` · `name TEXT NOT NULL` ·
`target_amount_minor BIGINT NOT NULL CHECK (> 0)` · `target_date DATE NULL` ·
`archived_at TIMESTAMPTZ NULL` · audit.

**No stored balance column.** Balance is `SUM(deposits) - SUM(withdrawals)`
(FR-M2-08). A stored balance is a second source of truth waiting to disagree.

### `savings_entries`

`id` · `household_id` · `goal_id REFERENCES savings_goals ON DELETE CASCADE` ·
`kind savings_entry_kind NOT NULL` ·
`amount_minor BIGINT NOT NULL CHECK (> 0)` · `occurred_on DATE NOT NULL` ·
`note TEXT NULL` · audit.

Index: `(goal_id, occurred_on)`.

A withdrawal and its `savings_withdrawal` income row are created and deleted in one
transaction. The cascade never runs on a goal with entries: the service refuses to
delete it, because those income rows would stay behind.

### `debts`

`id` · `household_id` · `member_id` ·
`creditor_type debt_creditor_type NOT NULL` · `creditor_label TEXT NOT NULL` ·
`principal_minor BIGINT NOT NULL CHECK (> 0)` ·
`annual_interest_rate NUMERIC(5,2) NULL` ·
`due_day SMALLINT NULL CHECK (due_day BETWEEN 1 AND 31)` ·
`status debt_status NOT NULL DEFAULT 'active'` · audit.

Optional installment plan (FR-M2-17): `installments_total SMALLINT NULL CHECK
(installments_total > 0)` · `installment_amount_minor BIGINT NULL CHECK
(installment_amount_minor > 0)` · `first_installment_on DATE NULL`.

- `CHECK ((installments_total IS NULL AND installment_amount_minor IS NULL AND first_installment_on IS NULL) OR (installments_total IS NOT NULL AND installment_amount_minor IS NOT NULL AND first_installment_on IS NOT NULL))`
  — the plan is all-or-nothing. A half-filled schedule computes nothing useful.

Outstanding is derived: `principal_minor - SUM(debt_payments.amount_minor)`
(FR-M2-11). `status` transitions to `paid` in the service layer when the
derived outstanding reaches zero.

**Everything about the installment plan is derived too** (FR-M2-18), never
stored: `installments_paid = floor(paid_total / installment_amount_minor)`,
`installments_remaining`, `next_installment_on = first_installment_on +
installments_paid months`, and `is_overdue`. A stored counter drifts the moment
a payment is edited.

### `debt_payments`

`id` · `household_id` · `debt_id REFERENCES debts ON DELETE CASCADE` ·
`amount_minor BIGINT NOT NULL CHECK (> 0)` · `paid_on DATE NOT NULL` ·
`note TEXT NULL` · audit.

---

## 6. Loans between members

The "one fact, one row" table. This is what makes the two sides unable to
disagree (FR-M2-13).

### `member_loans`

| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | `UUID PK` | |
| `household_id` | `UUID NOT NULL REFERENCES households ON DELETE CASCADE` | |
| `lender_member_id` | `UUID NOT NULL REFERENCES household_members ON DELETE RESTRICT` | |
| `borrower_member_id` | `UUID NOT NULL REFERENCES household_members ON DELETE RESTRICT` | |
| `amount_minor` | `BIGINT NOT NULL CHECK (amount_minor > 0)` | |
| `lent_on` | `DATE NOT NULL` | |
| `due_on` | `DATE NULL` | |
| `status` | `loan_status NOT NULL DEFAULT 'pending'` | |
| `note` | `TEXT NULL` | |

- `CHECK (lender_member_id <> borrower_member_id)`
- Both parties must belong to `household_id`; enforced in the service layer.
- Neither party may be a `guest` (FR-M2-15); service layer.
- Index: `(household_id, lender_member_id)` and `(household_id, borrower_member_id)`.

### `member_loan_payments`

`id` · `household_id` · `loan_id REFERENCES member_loans ON DELETE CASCADE` ·
`amount_minor BIGINT NOT NULL CHECK (> 0)` · `paid_on DATE NOT NULL` ·
`recorded_by_member_id` · audit.

Outstanding is derived. `status` moves `pending → partially_paid → paid` in the
service layer as payments land.

---

## 7. Household contribution

### `contribution_periods`

`id` · `household_id` · `period_month DATE NOT NULL` (always the 1st) ·
`goal_amount_minor BIGINT NOT NULL CHECK (> 0)` ·
`status period_status NOT NULL DEFAULT 'open'` · audit.

- `UNIQUE (household_id, period_month)` — one period per month (FR-M4-01).
- `CHECK (EXTRACT(DAY FROM period_month) = 1)`
- At most one is `open` per household. The service checks it under `SELECT ... FOR UPDATE`
  on the household, when creating and when reopening. There is no index for it: a household
  that already had two open keeps both, and closes them one by one.

### `contribution_pledges`

`id` · `household_id` · `period_id REFERENCES contribution_periods ON DELETE CASCADE` ·
`member_id` · `expected_amount_minor BIGINT NOT NULL CHECK (> 0)`.

`UNIQUE (period_id, member_id)`.

### `contributions`

| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | `UUID PK` | |
| `household_id` | `UUID NOT NULL` | |
| `period_id` | `UUID NOT NULL REFERENCES contribution_periods ON DELETE RESTRICT` | |
| `member_id` | `UUID NOT NULL REFERENCES household_members ON DELETE RESTRICT` | |
| `amount_minor` | `BIGINT NOT NULL CHECK (amount_minor > 0)` | |
| `paid_on` | `DATE NOT NULL` | |
| `note` | `TEXT NULL` | |
| `expense_transaction_id` | `UUID NOT NULL UNIQUE REFERENCES transactions ON DELETE RESTRICT` | The mirrored personal expense (FR-M4-05). |
| `in_kind` | `BOOLEAN NOT NULL DEFAULT false` | True when this came from a member paying a household expense directly (FR-M4-12). Counts toward the period **goal** but never enters the **pot balance** — that money went pocket-to-expense and never arrived (FR-M4-13). |

**The mirroring contract.** Creating a contribution writes the `transactions`
row and the `contributions` row **in one database transaction**. Deleting one
deletes both, in one transaction (FR-M4-06). `ON DELETE RESTRICT` on
`expense_transaction_id` guarantees the transaction cannot be removed out from
under the contribution — deletion must go through the service, which unlinks
and removes both in the correct order.

`UNIQUE` on `expense_transaction_id` guarantees one contribution never claims
another's expense.

---

## 8. Visibility

### `visibility_settings`

| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | `UUID PK` | |
| `household_id` | `UUID NOT NULL` | |
| `member_id` | `UUID NOT NULL REFERENCES household_members ON DELETE CASCADE` | |
| `module` | `visibility_module NOT NULL` | |
| `level` | `visibility_level NOT NULL` | |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT now()` | |

- `UNIQUE (member_id, module)`
- Four rows seeded on membership creation: `income`, `expenses`, `savings` →
  `summary`; `debts` → `private` (FR-M3-03).
- A missing row resolves to the module default, **never to `public`**
  (VR-05, fail closed).

---

## 8B. Household ledger (Phase 1)

### `household_expenses`

| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | `UUID PK` | |
| `household_id` | `UUID NOT NULL REFERENCES households ON DELETE CASCADE` | |
| `category_id` | `UUID NOT NULL REFERENCES categories ON DELETE RESTRICT` | Must be an `expense` category. |
| `amount_minor` | `BIGINT NOT NULL CHECK (amount_minor > 0)` | |
| `occurred_on` | `DATE NOT NULL` | |
| `note` | `TEXT NULL` | |
| `funding` | `expense_funding NOT NULL` | `pot` or `member` (FR-M4-10). |
| `paid_by_member_id` | `UUID NULL REFERENCES household_members ON DELETE RESTRICT` | Required when `funding = 'member'`. |
| `expense_transaction_id` | `UUID NULL UNIQUE REFERENCES transactions ON DELETE RESTRICT` | The payer's mirrored personal expense (FR-M4-11). |

- `CHECK ((funding = 'pot' AND paid_by_member_id IS NULL AND expense_transaction_id IS NULL) OR (funding = 'member' AND paid_by_member_id IS NOT NULL AND expense_transaction_id IS NOT NULL))`
- Index: `(household_id, occurred_on DESC)`

**The in-kind link.** When a `member`-funded expense is marked in kind
(FR-M4-12), the service also creates a `Contribution` whose
`expense_transaction_id` points at the **same** transaction this row points at.
One transaction, referenced from two places, so the member's ledger records the
money leaving exactly once. Finding the contribution for a household expense is
a join through the transaction; there is deliberately no second FK to keep in
sync.

**Pot balance is derived** (FR-M4-13), never a column:

```sql
SELECT
  COALESCE((SELECT SUM(amount_minor) FROM contributions
            WHERE household_id = :h AND in_kind = false), 0)
- COALESCE((SELECT SUM(amount_minor) FROM household_expenses
            WHERE household_id = :h AND funding = 'pot'), 0)
```

---

## 8C. Chores (Phase 3)

### `households` — one added column

`effort_window_days SMALLINT NOT NULL DEFAULT 60 CHECK (effort_window_days BETWEEN 7 AND 365)`

The rolling window over which effort balances are computed (FR-M8-08).

### `chores`

`id` · `household_id` · `name TEXT NOT NULL` · `description TEXT NULL` ·
`frequency chore_frequency NOT NULL` ·
`effort_points SMALLINT NOT NULL CHECK (effort_points BETWEEN 1 AND 10)` ·
`activities TEXT[] NOT NULL DEFAULT '{}'` ·
`requirements TEXT[] NOT NULL DEFAULT '{}'` ·
`expectation TEXT NULL` ·
`archived_at TIMESTAMPTZ NULL` · audit.

**Why native arrays and not child tables or JSONB** (FR-M8-16): the catalogue
is ordered *content* belonging to one chore — no identity, no lifecycle, never
filtered or joined on, always read and written whole with its parent. Child
tables would add joins for something nothing queries; JSONB would introduce
untyped data into a schema that has none. `TEXT[]` is native, ordered and
typed. Caps (20 items, 120 characters) are enforced in the Pydantic layer.

- `UNIQUE (household_id, name)`
- Seeded defaults (FR-M8-02): Sacar la basura 1, Tender camas 2, Lavar platos 3,
  Lavar ropa 4, Cocinar 5, Trapear 5, Limpiar baño 7.

### `chore_cycles`

`id` · `household_id` · `starts_on DATE NOT NULL` · `ends_on DATE NOT NULL` ·
`seed BIGINT NOT NULL DEFAULT 0` ·
`generated_at TIMESTAMPTZ NOT NULL DEFAULT now()`.

`seed` is the RNG seed that produced this cycle's assignments (FR-M8-17).
Storing it makes the draw reproducible: the wheel replays the identical spin
for every viewer, and re-running the same seed yields the same assignments.
Cycles drawn before the column existed carry `0`, which marks them as *not*
reproducible rather than implying a seed they never had.

- `UNIQUE (household_id, starts_on)` — a cycle is generated once.
- `CHECK (ends_on >= starts_on)`

### `chore_assignments`

| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | `UUID PK` | |
| `household_id` | `UUID NOT NULL` | |
| `cycle_id` | `UUID NOT NULL REFERENCES chore_cycles ON DELETE CASCADE` | |
| `chore_id` | `UUID NOT NULL REFERENCES chores ON DELETE RESTRICT` | |
| `member_id` | `UUID NOT NULL REFERENCES household_members ON DELETE RESTRICT` | Current assignee; changes on reassignment. |
| `due_on` | `DATE NOT NULL` | |
| `status` | `assignment_status NOT NULL DEFAULT 'pending'` | |
| `effort_points` | `SMALLINT NOT NULL` | **Frozen at assignment time** (FR-M8-04). Re-pricing a chore never rewrites history. |
| `completed_at` | `TIMESTAMPTZ NULL` | |
| `completed_by_member_id` | `UUID NULL REFERENCES household_members` | Credit follows whoever actually did it (FR-M8-11). |

- `CHECK ((status = 'done') = (completed_at IS NOT NULL))`
- Index: `(household_id, member_id, due_on)` and `(cycle_id)`

### `member_absences`

`id` · `household_id` · `member_id` · `starts_on DATE NOT NULL` ·
`ends_on DATE NOT NULL` · `reason TEXT NULL` · audit.

- `CHECK (ends_on >= starts_on)`
- Index: `(household_id, member_id, starts_on)`

### `effort_adjustments`

`id` · `household_id` · `member_id` · `points INT NOT NULL CHECK (points <> 0)` ·
`reason TEXT NOT NULL` · `created_by_member_id` · audit.

Manual, attributed, auditable corrections only (FR-M8-14). **Absence
compensation does NOT write rows here** — it is emergent from the balance rule
(FR-M8-13), and a table that duplicated that mechanism would be a second source
of truth for fairness.

**Effort balance is derived:**

```sql
SELECT COALESCE(SUM(a.effort_points), 0) + COALESCE((
         SELECT SUM(points) FROM effort_adjustments
         WHERE member_id = :m AND created_at >= :window_start), 0)
FROM chore_assignments a
WHERE a.completed_by_member_id = :m
  AND a.status = 'done'
  AND a.completed_at >= :window_start
```

---

## 8D. Credit cards (Phase 1)

A revolving debt with a statement cycle. Deliberately **not** a row in `debts`
— see `docs/glossary.md` §2. Legacy `debt` rows with `creditor_type =
'credit_card'` are backfilled into this module and the value is dropped from
`debt_creditor_type` (migration order §9, entries 17–18).

### `credit_cards`

| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | `UUID PK` | |
| `household_id` | `UUID NOT NULL REFERENCES households ON DELETE CASCADE` | |
| `member_id` | `UUID NOT NULL REFERENCES household_members ON DELETE RESTRICT` | |
| `nickname` | `TEXT NOT NULL` | "Visa Bancolombia". |
| `bank_label` | `TEXT NOT NULL` | |
| `credit_limit_minor` | `BIGINT NOT NULL CHECK (> 0)` | |
| `interest_rate_monthly_pct` | `NUMERIC(5,2) NOT NULL CHECK (>= 0)` | |
| `minimum_payment_pct` | `NUMERIC(5,2) NOT NULL CHECK (>= 0)` | |
| `minimum_payment_floor_minor` | `BIGINT NULL CHECK (IS NULL OR > 0)` | |
| `statement_cutoff_day` | `SMALLINT NOT NULL CHECK (BETWEEN 1 AND 31)` | In a month without that day, its last day. |
| `payment_due_days` | `SMALLINT NOT NULL DEFAULT 15 CHECK (> 0)` | Days from cutoff to due date. |
| `status` | `credit_card_status NOT NULL DEFAULT 'active'` | |
| `minimum_method` | `credit_card_minimum_method NOT NULL DEFAULT 'installments'` | How the minimum payment is worked out. |
| `interest_from_purchase` | `BOOLEAN NOT NULL DEFAULT false` | Interest runs from the purchase date. |
| `advance_rate_monthly_pct` | `NUMERIC(5,2) NULL CHECK (IS NULL OR >= 0)` | `NULL` means the ordinary rate. |
| `management_fee_minor` | `BIGINT NULL CHECK (IS NULL OR > 0)` | Charged in every statement. |
| `network` | `VARCHAR(10) NULL` | `visa`, `mastercard` or `amex`. |
| `last_four` | `VARCHAR(4) NULL` | Four digits, to tell cards apart. The full number is never stored. |
| `expires` | `VARCHAR(5) NULL` | `MM/YY`, as printed. |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | |

### `credit_card_purchases`

| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | `UUID PK` | |
| `household_id` | `UUID NOT NULL` | |
| `card_id` | `UUID NOT NULL REFERENCES credit_cards ON DELETE CASCADE` | |
| `description` | `TEXT NOT NULL` | |
| `category_id` | `UUID NULL REFERENCES categories ON DELETE RESTRICT` | |
| `amount_minor` | `BIGINT NOT NULL CHECK (> 0)` | |
| `purchased_on` | `DATE NOT NULL` | |
| `installments_total` | `SMALLINT NULL CHECK (IS NULL OR > 0)` | |
| `installment_amount_minor` | `BIGINT NULL CHECK (IS NULL OR > 0)` | |
| `first_installment_on` | `DATE NULL` | |
| `counts_on` | `DATE NULL` | The day it counts toward a cycle. `NULL` means `purchased_on`. |
| `kind` | `credit_card_purchase_kind NOT NULL DEFAULT 'purchase'` | `advance`: cash advance. `charge`: insurance or commission. `opening`: debt the card already had. |
| `monthly_rate_pct` | `NUMERIC(5,2) NULL CHECK (IS NULL OR >= 0)` | The rate copied when it was recorded. `NULL`: it bills `installment_amount_minor` with no interest on top. |
| `settled_by_payment_id` | `UUID NULL REFERENCES credit_card_payments ON DELETE SET NULL` | The payment that settled the whole card. |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | |
| `plan_line_id` | `UUID NULL REFERENCES plan_lines ON DELETE SET NULL` | The line of the plan the owner chose. Private (§8D2). |
| `plan_month` | `DATE NULL`, first of a month | The month it counts in. Null means the one of its date. |
| `subcategory_id` | `UUID NULL REFERENCES subcategories ON DELETE SET NULL` | Private. |

- `CHECK ((installments_total IS NULL AND installment_amount_minor IS NULL AND first_installment_on IS NULL) OR (installments_total IS NOT NULL AND installment_amount_minor IS NOT NULL AND first_installment_on IS NOT NULL))`
  — same all-or-nothing shape as the `debts` installment `CHECK` (INV-D-13).
- Index: `(card_id, purchased_on)`
- `counts_on` is set on creation, with the card locked: the later of
  `purchased_on` and the start of the open cycle (the day after the last
  statement or, before any, the household's day on which the card was
  created). When the bank's figures close that statement they already include
  the entry, so it keeps `purchased_on` and adds nothing, unless it is sent
  with `billed_next`. Statements, the cycle balance and deletion follow it; budgets and
  the monthly summary follow `purchased_on`.
- With `monthly_rate_pct`, one installment is billed in each statement from the
  cycle that includes `counts_on`; see *What a purchase bills*. Without it,
  each installment falls due on the later of its scheduled date and
  `counts_on`, so several can fall in the same cycle.
- `installments_total IS NULL` is a purchase billed whole. A request for one
  installment is stored that way.
- Increases the card's balance only. Never an expense until paid — see the
  `debt` vs `member_loan` note in `docs/glossary.md` §2, same principle.

### `credit_card_payments`

| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | `UUID PK` | |
| `household_id` | `UUID NOT NULL` | |
| `card_id` | `UUID NOT NULL REFERENCES credit_cards ON DELETE CASCADE` | |
| `amount_minor` | `BIGINT NOT NULL CHECK (> 0)` | |
| `paid_on` | `DATE NOT NULL` | |
| `note` | `TEXT NULL` | |
| `counts_on` | `DATE NULL` | The day it counts toward a cycle. `NULL` means `paid_on`. |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | |

- Index: `(card_id, paid_on)`
- `counts_on` follows the same rule as in `credit_card_purchases`.
- Never writes a row to `transactions` and never affects `expenses_minor` in
  any summary (INV-D-16) — it reduces the card's outstanding balance, the same
  way a `debt_payment` does.

### `credit_card_statements`

| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | `UUID PK` | |
| `household_id` | `UUID NOT NULL` | |
| `card_id` | `UUID NOT NULL REFERENCES credit_cards ON DELETE CASCADE` | |
| `cycle_starts_on` | `DATE NOT NULL` | |
| `cycle_ends_on` | `DATE NOT NULL` | |
| `generated_at` | `TIMESTAMPTZ NOT NULL DEFAULT now()` | |
| `opening_balance_minor` | `BIGINT NOT NULL CHECK (>= 0)` | |
| `purchases_total_minor` | `BIGINT NOT NULL CHECK (>= 0)` | |
| `installments_due_minor` | `BIGINT NOT NULL CHECK (>= 0)` | |
| `interest_charged_minor` | `BIGINT NOT NULL CHECK (>= 0)` | |
| `payments_total_minor` | `BIGINT NOT NULL CHECK (>= 0)` | |
| `closing_balance_minor` | `BIGINT NOT NULL CHECK (>= 0)` | |
| `minimum_payment_minor` | `BIGINT NOT NULL CHECK (>= 0)` | |
| `payment_due_on` | `DATE NOT NULL` | |
| `fees_total_minor` | `BIGINT NOT NULL DEFAULT 0 CHECK (>= 0)` | Charges and the management fee. |
| `credit_balance_minor` | `BIGINT NOT NULL DEFAULT 0 CHECK (>= 0)` | What was paid over everything billed. |
| `confirmed_minimum_minor`, `confirmed_total_minor` | `BIGINT NULL CHECK (>= 0)` | The bank's own figures. |
| `confirmed_due_on` | `DATE NULL` | |
| `confirmed_at` | `TIMESTAMPTZ NULL` | |

- `CHECK (num_nonnulls(confirmed_*) IN (0, 4))` — the bank's figures come together.
- `UNIQUE (card_id, cycle_starts_on)` — a statement is generated once per cycle.
- Index: `(card_id, cycle_starts_on)`
- **Its calculated figures are frozen at generation, never updated or
  regenerated** (INV-D-14). Only the `confirmed_*` columns are added later. A
  purchase or payment already folded into a generated statement cannot be
  deleted (INV-D-15).
- `interest_charged_minor` is the installments' own interest plus the interest on
  what was not paid on time: the card's monthly rate on
  `min(opening - previous interest, opening - paid on time)`, never below 0.
  *Previous interest* is what the previous statement charged. *Paid on time* is
  the sum of the payments counting in this cycle whose `paid_on` is on or
  before the previous statement's `payment_due_on`, whenever they were
  recorded. A statement paid in full and on time charges nothing.
- `closing_balance_minor` − `credit_balance_minor` = opening + purchases +
  installments + interest + fees − payments − the previous statement's
  `credit_balance_minor`. At most one of the two is above 0.
- `minimum_payment_minor` is the whole `closing_balance_minor` with the
  `installments` method. With `percentage` it is the interest, the
  installments and `minimum_payment_pct` of the rest, at least the floor.
- With the bank's figures, the next statement opens with
  `confirmed_minimum_minor` (`installments`), or with `confirmed_total_minor`
  minus the installment capital not billed by that statement (`percentage`).
  On time means by `confirmed_due_on`. Only the latest statement takes them.
  The first time, entries dated by its cut-off that counted in the open cycle
  go back to their own date, except those listed in `billed_next`.
- A cycle ends on the first `statement_cutoff_day` from its start. When the day
  has just moved and that is less than 20 days away, it ends a month later.
- `opening_balance_minor` includes the interest of every earlier statement and
  only the latest one is deducted, so older unpaid interest still accrues.

### What a purchase bills

`services/credit_card_plans.py`, in whole minor units, rounded half up. A
month is 30 days; *by days* is amount × rate × days from `purchased_on` to the
cut-off ÷ 30.

| Kind | Capital | Interest in its first statement | Interest afterwards |
| ---- | ------- | ------------------------------- | ------------------- |
| `purchase`, one installment | Whole | None; by days if `interest_from_purchase` | — |
| `purchase`, several | Equal parts, the last with the remainder | None; by days if `interest_from_purchase` | Rate × capital pending before that installment |
| `advance` | As a purchase | By days, always | As a purchase |
| `opening` | As a purchase | A whole month; none in one installment | As a purchase |
| `charge`, management fee | Whole, in `fees_total_minor` | None | — |

A payment recorded with `settles_all` marks every purchase still pending with
`settled_by_payment_id`. Their remaining capital is billed on the payment's
date with no more interest; what falls on or before that date is billed as
usual. Deleting the payment, while its cycle is open, brings the plans back.

### Derived card figures

Never stored. `card_figures` in `services/credit_cards.py` computes them all,
for every endpoint. *Paid* is the payments whose `counts_on` falls after the
latest statement's `cycle_ends_on` and up to today, plus that statement's
`credit_balance_minor`. *The statement* means the bank's figures when they were
confirmed.

| Figure | Rule (each at least 0) |
| ------ | ---- |
| `outstanding_minor` | The statement's balance − paid. |
| `remaining_minimum_minor` | The statement's minimum − paid. |
| `current_cycle_balance_minor` | Purchases, installments, their interest and fees fallen due in the open cycle, minus what was paid over the statement's balance. |
| `deferred_minor` | Installment capital not fallen due. Without a rate, `amount_minor` × installments not fallen due ÷ `installments_total`, rounded down. |
| `total_debt_minor` | Outstanding + open cycle + deferred, minus what was paid over the first two. |
| `available_minor` | `credit_limit_minor` − total debt. |
| `next_statement_minor` | What the open cycle will add by `next_cutoff_on` if nothing else is bought. Leaves out what is still outstanding, but counts its interest once the limit date has passed. |

`credit_used_ratio` is the total debt over the limit, and can exceed 1. Before
the first statement its balance and minimum are 0.

### `category_budgets`

The personal hub's monthly limits. Each member sees only their own.

| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | `UUID PK` | |
| `household_id` | `UUID NOT NULL REFERENCES households ON DELETE CASCADE` | |
| `member_id` | `UUID NOT NULL REFERENCES household_members ON DELETE CASCADE` | |
| `category_id` | `UUID NOT NULL REFERENCES categories ON DELETE RESTRICT` | An expense category. |
| `amount_minor` | `BIGINT NOT NULL CHECK (> 0)` | One limit for every month. |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | |

- Unique: `(member_id, category_id)`
- **No spent column.** Spending is the ledger's expenses by primary category plus
  card purchases, in full, by purchase date. The `opening` and `advance` kinds
  are not spending.

### 8D2. The monthly plan

Private to each member, like the rest of the hub. `plan_sections`, `plan_lines`
and `subcategories` carry `id`, `household_id`, `member_id` (both `ON DELETE
CASCADE`), `created_at` and `updated_at`; only the rest is listed here.

| Table | Columns |
| ----- | ------- |
| `plan_sections` | `kind VARCHAR(10)` (`income`, `bill`, `debt`, `spend`, `save`), `name VARCHAR(40)`, `position` |
| `plan_lines` | `section_id`, `name VARCHAR(80)`, `amount_minor > 0`, `due_day` 1 to 31, `starts_month`, `ends_month`, `months SMALLINT[]` (null is every month), `category_id` (`RESTRICT`), `subcategory_id` and `goal_id` (`SET NULL`), `counts_next_month`, `is_reserved`, `position` |
| `subcategories` | `category_id` (`CASCADE`), `name VARCHAR(40)`. Unique `(member_id, category_id, name)`, ignoring case in the service |

- **Nothing paid, left or done is stored.** All of it is derived from the ledger,
  the cards, the debts and the savings.
- A line repeats by itself. Changing it from a month on closes the row and starts
  another, and its movements of those months follow; the months before never change.
- Debts and cards are never lines: they come from their modules on every read.
- What is left is the income minus the rest. A bill counts what was paid, or its
  plan until then. Spending and savings count the higher of plan and real.
  Reserved money counts its plan.
- A card purchase paid in one go counts the month it was bought. Its statement is
  due in full, but takes away only what was not counted yet: installments,
  interest, fees and what was bought before the plan. A purchase in installments
  counts only there.
- A movement without a chosen line goes to the only one with its subcategory or,
  for income and spending, with its category. Two that fit, or none, leave it
  unplanned. A bill is never called paid because of its category alone.
- Income with `counts_next_month` belongs to the month about to start, or to the
  one that just did when it arrives by the 15th.

### `notice_log`

What was emailed and what was dismissed. **Never the notices themselves**: they
are derived on every read, so one is gone as soon as the payment is recorded.

| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | `UUID PK` | |
| `household_id` | `UUID NOT NULL REFERENCES households ON DELETE CASCADE` | |
| `member_id` | `UUID NOT NULL REFERENCES household_members ON DELETE CASCADE` | |
| `notice_key` | `VARCHAR(120) NOT NULL` | Kind, id and due date or month: `card_payment:<id>:2026-12-30`, `budget_near:<id>:2026-12`. |
| `stage` | `VARCHAR(10) NOT NULL` | `soon` / `tomorrow` / `overdue` / `exceeded` when emailed, `dismissed` when hidden in the app. |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT now()` | |

- Unique: `(member_id, notice_key, stage)`
- An emailed stage is written only after the email was accepted, with the
  member's row locked, so two runs at once send one email.

---

## 8E. Gym (personal hub)

Private to each member: no other member reads any of it, whatever their role.
The tables carry `id`, `household_id`, `member_id`, `created_at` and
`updated_at` as `category_budgets` does; only the rest is listed here.

**Weights are integer grams.** They are rounded to pounds or kilos when shown,
never when stored.

The exercise catalog is **not** a table. It is a file of the API package
(`family_api/data/exercises.json`), so a name is corrected without a migration.
RepDB's exercises join it when the API starts, from a file that every build
downloads and git ignores: see `family_api/data/README.md`. Their keys start with
`repdb-`; ours never change, because saved routines point to them.

### `gym_settings`

| Column | Type | Notes |
| ------ | ---- | ----- |
| `weight_unit` | `gym_weight_unit NOT NULL DEFAULT 'lb'` | How weights are shown. |

- Unique: `(member_id)`. No row means the default; reading does not create one.

### `gym_custom_exercises`

| Column | Type | Notes |
| ------ | ---- | ----- |
| `name` | `VARCHAR(120) NOT NULL` | |
| `primary_muscle` | `VARCHAR(30) NOT NULL` | A key of `glossary.md` §5C, checked by the API. |
| `secondary_muscles` | `TEXT[] NOT NULL DEFAULT '{}'` | Same keys. |
| `equipment` | `VARCHAR(30) NOT NULL` | Same section. |
| `measure` | `gym_measure NOT NULL` | |
| `archived_at` | `TIMESTAMPTZ` | Never deleted: a routine may use it. |

### `gym_routines`

| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | `UUID PK` | **Generated by the web client**, so saving twice leaves one. |
| `name` | `VARCHAR(80) NOT NULL` | |
| `weekday` | `SMALLINT CHECK (BETWEEN 0 AND 6)` | 0 is Monday. Null: no fixed day. |
| `notes` | `TEXT` | |
| `archived_at` | `TIMESTAMPTZ` | |

- Unique: `(member_id, weekday) WHERE archived_at IS NULL` — one active routine
  per person and day.

### `gym_routine_exercises`

| Column | Type | Notes |
| ------ | ---- | ----- |
| `routine_id` | `UUID NOT NULL REFERENCES gym_routines ON DELETE CASCADE` | |
| `position` | `SMALLINT NOT NULL` | From 0. |
| `exercise_key` | `VARCHAR(120)` | A key of the catalog. No foreign key: the catalog is a file. |
| `custom_exercise_id` | `UUID REFERENCES gym_custom_exercises ON DELETE RESTRICT` | |
| `sets` | `SMALLINT NOT NULL CHECK (> 0)` | How many it has. Part of the summary below. |
| `target_min`, `target_max` | `SMALLINT` | Summary: those of its first working set. |
| `rir_min`, `rir_max` | `SMALLINT` | Both or none. |
| `failure_sets` | `SMALLINT NOT NULL DEFAULT 0` | Summary: how many go to failure. |
| `rest_seconds` | `SMALLINT` | |
| `start_weight_g` | `INTEGER CHECK (>= 0)` | Summary: grams of its first working set. |
| `note` | `TEXT` | |

- `CHECK (num_nonnulls(exercise_key, custom_exercise_id) = 1)`
- Unique: `(routine_id, position)`
- **The summary is not a second source of truth.** It is written from
  `gym_routine_sets` for the API before `0038_gym_sessions`, which knows nothing
  else. It is read only for an exercise without rows there: one that the old
  version saved while the new one was starting. A later migration can drop it.

### `gym_routine_sets`

Each planned set, with its own goal. Rest and RIR are the exercise's.

| Column | Type | Notes |
| ------ | ---- | ----- |
| `routine_exercise_id` | `UUID NOT NULL REFERENCES gym_routine_exercises ON DELETE CASCADE` | |
| `position` | `SMALLINT NOT NULL` | From 0. |
| `kind` | `gym_set_kind NOT NULL` | |
| `target_min`, `target_max` | `SMALLINT` | Reps or seconds, by the exercise's `measure`. Both or none. |
| `weight_g` | `INTEGER CHECK (>= 0)` | Grams. |
| `to_failure` | `BOOLEAN NOT NULL` | |

- Unique: `(routine_exercise_id, position)`

### `gym_sessions`

What was trained. The name and the goals are **copies** of the routine: editing
or archiving it later does not rewrite a past session.

| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | `UUID PK` | **Generated by the web client**, so saving twice leaves one. |
| `routine_id` | `UUID REFERENCES gym_routines ON DELETE SET NULL` | Null: a free session. |
| `name` | `VARCHAR(80) NOT NULL` | |
| `performed_on` | `DATE NOT NULL` | The day of `started_at` in the household's timezone. Set by the API. |
| `started_at` | `TIMESTAMPTZ NOT NULL` | |
| `finished_at` | `TIMESTAMPTZ` | Null while it is open. Never before `started_at`. |
| `notes` | `TEXT` | |
| `revision` | `INTEGER NOT NULL CHECK (> 0)` | Grows by one with every change saved. |

- Unique: `(member_id) WHERE finished_at IS NULL` — one unfinished session per
  person.
- Index: `(member_id, started_at, id)`
- Deleted for real, with its exercises and sets.

### `gym_session_exercises`

| Column | Type | Notes |
| ------ | ---- | ----- |
| `session_id` | `UUID NOT NULL REFERENCES gym_sessions ON DELETE CASCADE` | |
| `position` | `SMALLINT NOT NULL` | From 0. |
| `exercise_key`, `custom_exercise_id` | as in `gym_routine_exercises` | Exactly one. |
| `rir_min`, `rir_max`, `rest_seconds` | as in `gym_routine_exercises` | Copied. |
| `skipped` | `BOOLEAN NOT NULL` | Its sets stay, not done. |
| `note` | `TEXT` | |

- Unique: `(session_id, position)`

### `gym_sets`

| Column | Type | Notes |
| ------ | ---- | ----- |
| `session_exercise_id` | `UUID NOT NULL REFERENCES gym_session_exercises ON DELETE CASCADE` | |
| `position` | `SMALLINT NOT NULL` | From 0. |
| `kind` | `gym_set_kind NOT NULL` | |
| `weight_g` | `INTEGER CHECK (>= 0)` | Grams. Null: no weight. |
| `reps`, `seconds` | `SMALLINT CHECK (>= 0)` | At most one of the two. |
| `rir` | `SMALLINT CHECK (>= 0)` | |
| `target_min`, `target_max`, `to_failure` | as in `gym_routine_sets` | The goal, copied. |
| `done` | `BOOLEAN NOT NULL` | |

- Unique: `(session_exercise_id, position)`

**Records, the last time and the estimated 1RM are not stored.** They are worked
out on read, so correcting or deleting a session corrects them too.

---

## 8F. Travel (personal hub)

Private to each member: no other member reads any of it, whatever their role.

### `travel_places`

A country, or a city of one.

| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | `UUID PK` | |
| `household_id` | `UUID NOT NULL REFERENCES households ON DELETE CASCADE` | |
| `member_id` | `UUID NOT NULL REFERENCES household_members ON DELETE CASCADE` | |
| `status` | `travel_status NOT NULL` | |
| `country_code` | `VARCHAR(2) NOT NULL` | Two capitals, on the list of `family_api/data/countries.json`. |
| `city` | `VARCHAR(120)` | Null: the whole country. Never blank. |
| `latitude`, `longitude` | `NUMERIC(7,4)` | Both or neither, and only with a city. A city that is not on the list has none. |
| `year` | `SMALLINT CHECK (>= 1900)` | Only with `visited`. |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | |

- Unique: `(member_id)` where `status = 'home'`
- Unique: `(member_id, country_code, lower(coalesce(city, '')))` where `status = 'wish'`
- Index: `(member_id)`
- The service holds what a constraint cannot: the country is on the list, the
  year is not after the current one in the household's timezone, and a member
  has at most 1,000 places, counted with their row locked.
- **Whether a country counts as visited is not stored.** It does when it has a
  `visited` or `home` place.

The list of countries is **not** a table. `apps/web/scripts/build-travel-map.mjs`
writes it together with the map the web draws, so both have the same ones.

---

## 8G. Lists (personal hub)

Private to each member: no other member reads any of it, whatever their role.

### `lists`

| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | `UUID PK` | |
| `household_id` | `UUID NOT NULL REFERENCES households ON DELETE CASCADE` | |
| `member_id` | `UUID NOT NULL REFERENCES household_members ON DELETE CASCADE` | |
| `name` | `VARCHAR(60) NOT NULL` | Never blank. |
| `kind` | `list_kind NOT NULL` | Set when the list is created, and never changed. |
| `icon` | `VARCHAR(30) NOT NULL` | A key the web draws. |
| `position` | `INTEGER NOT NULL` | A new list goes last. |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | |

- Index: `(member_id, position)`

### `list_items`

It has neither `household_id` nor `member_id`: its list says whose it is, so it
also goes along with the list when its owner moves to another household.

| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | `UUID PK` | |
| `list_id` | `UUID NOT NULL REFERENCES lists ON DELETE CASCADE` | |
| `name` | `VARCHAR(200) NOT NULL` | Never blank. |
| `group_name` | `VARCHAR(60)` | A label of its own, such as a room. Not a category. |
| `price_minor` | `BIGINT CHECK (> 0)` | A guess, in the household's currency. Only in `buy`. |
| `priority` | `list_item_priority` | Only in `buy`. |
| `url` | `VARCHAR(2000)` | Only `http` or `https`. |
| `note` | `VARCHAR(500)` | |
| `status` | `list_item_status NOT NULL DEFAULT 'todo'` | `doing` only in `watch`. |
| `done_at` | `TIMESTAMPTZ` | Set exactly while `done`. |
| `transaction_id` | `UUID REFERENCES transactions ON DELETE SET NULL` | The expense it became. |
| `card_purchase_id` | `UUID REFERENCES credit_card_purchases ON DELETE SET NULL` | The same, paid by card. At most one of the two. |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | |

- Index: `(list_id)`, and partial ones on `transaction_id` and `card_purchase_id`
- The service holds what a constraint cannot: the fields of each kind, that the
  expense is the member's own, at most 100 lists for each member and 1,000 things
  for each list.
- **A list is never money.** Its prices are in no total of the ledger. Only the
  expense the member records is, and deleting it leaves the thing in its list.

---

## 8H. Areas and notes (personal hub)

Private to each member: no other member reads any of it, whatever their role.

### `areas`

A part of someone's life, such as their studies. It belongs to no module: notes
use it today, and another one can use the same table.

| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | `UUID PK` | |
| `household_id` | `UUID NOT NULL REFERENCES households ON DELETE CASCADE` | |
| `member_id` | `UUID NOT NULL REFERENCES household_members ON DELETE CASCADE` | |
| `name` | `VARCHAR(60) NOT NULL` | Never blank. |
| `icon` | `VARCHAR(30) NOT NULL` | A key the web draws. |
| `position` | `INTEGER NOT NULL` | A new area goes last. |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | |

- Index: `(member_id, position)`

### `notes`

Pages inside pages.

| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | `UUID PK` | The web can choose it, so a retry creates nothing. |
| `household_id` | `UUID NOT NULL REFERENCES households ON DELETE CASCADE` | |
| `member_id` | `UUID NOT NULL REFERENCES household_members ON DELETE CASCADE` | |
| `area_id` | `UUID REFERENCES areas ON DELETE SET NULL` | Always the one of the page at the top of the branch. |
| `parent_id` | `UUID REFERENCES notes ON DELETE CASCADE` | The page it is in. |
| `position` | `INTEGER NOT NULL` | Among its siblings. |
| `title` | `VARCHAR(200) NOT NULL DEFAULT ''` | Empty is shown as «Sin título». |
| `icon` | `VARCHAR(30)` | A key the web draws, or an emoji. |
| `content` | `JSONB NOT NULL` | The document of the editor, with the version of its format. At most 500 KB. |
| `content_text` | `TEXT NOT NULL DEFAULT ''` | What `content` says, for the search. Only the API writes it. |
| `pinned` | `BOOLEAN NOT NULL DEFAULT false` | A favorite. |
| `deleted_at` | `TIMESTAMPTZ` | In the trash since then. The same moment for all that went in one action. |
| `edited_at` | `TIMESTAMPTZ NOT NULL` | Of the title, the icon or the content. It is also the version of the page. |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | |

- `CHECK`: not its own parent, and `content` is a document
- Indexes: `(member_id, position)`, `(area_id)` and `(parent_id)`
- The service holds what a constraint cannot, with the member locked: that the area
  and the parent are the member's own, that no page ends up inside itself, and at
  most 20 levels, 50 areas, 2,000 pages and 10 MB for each member, trash included.
- Deleting an area leaves its pages without area, in one transaction.

---

## 9. Migration order

Alembic revisions, in dependency order. One concern per revision.

1. `enums` — all `CREATE TYPE` statements, plus the `citext` extension.
2. `users`, `refresh_tokens`
3. `households`, `household_members`, `invite_codes`
4. `categories` (+ the per-household seeding function)
5. `transactions`
6. `savings_goals`, `savings_entries`
7. `debts`, `debt_payments`
8. `member_loans`, `member_loan_payments`
9. `contribution_periods`, `contribution_pledges`, `contributions`
10. `visibility_settings`
11. `indexes` — the composite read-path indexes listed above
12. `household_expenses` (+ `contributions.in_kind`) — Phase 1
13. `debt_installments` — the three optional columns on `debts` — Phase 1
14. `chores`, `chore_cycles`, `chore_assignments` — Phase 3
15. `member_absences`, `effort_adjustments`, `households.effort_window_days` — Phase 3
16. `chores.{activities,requirements,expectation}` + `chore_cycles.seed` — Phase 3
17. `credit_card_status`, `credit_cards`, `credit_card_purchases`, `credit_card_payments`, `credit_card_statements` — Phase 1
18. Backfill legacy `credit_card` debts into `credit_cards`, then drop `credit_card` from `debt_creditor_type` — Phase 1
19. `users.personal_hub_enabled`
20. `category_budgets`
21. `password_reset_tokens`
22. `card_plans` — `credit_card_minimum_method`, `credit_card_purchase_kind`, purchase plans, fees and the bank's figures
23. `notices` — `users.notice_emails_enabled`, `notice_log`
24. `gym` — `gym_weight_unit`, `gym_measure`, `gym_settings`, `gym_custom_exercises`, `gym_routines`, `gym_routine_exercises`
25. `gym_sessions` — `gym_set_kind`, `gym_sessions`, `gym_session_exercises`, `gym_sets`, `gym_routine_sets`
26. `travel_places` — `travel_status`, `travel_places`
27. `modules_and_welcome` — `users.disabled_modules`, `households.disabled_modules`, `users.welcome`
28. `monthly_plan` — `plan_sections`, `subcategories`, `plan_lines`, and where each movement sits
29. `one_current_household` — one membership at a time that is not inactive
30. `lists` — `list_kind`, `list_item_status`, `list_item_priority`, `lists`, `list_items`
31. `notes` — `areas`, `notes`

Every revision must have a working `downgrade()`. Every revision is applied and
rolled back once in CI against an empty database before it is considered done.

---

## 10. Invariants not expressible in DDL

These live in the service layer, each inside the transaction that could violate
it, each with a named test.

| ID | Invariant |
| -- | --------- |
| INV-R-01 | A household always has ≥ 1 active admin. |
| INV-D-01 | A contribution and its mirrored expense are created and deleted atomically. |
| INV-D-02 | Both loan parties belong to the same household as the loan, and neither is a guest. |
| INV-D-03 | Every finance row's `household_id` matches its member's `household_id`. |
| INV-D-04 | A transaction's `category_id` belongs to the same household and matches the transaction's `kind`. |
| INV-D-05 | Invite redemption never pushes `uses` past `max_uses` under concurrency. |
| INV-D-06 | A derived transaction (`source <> 'manual'`) is never edited or deleted through the transactions API. |
| INV-D-07 | A `member`-funded household expense and its mirrored personal transaction are created, edited and deleted atomically (FR-M4-11). An edit also reaches the in-kind contribution's date and note, never its period. Correcting or deleting that contribution reaches the expense the same way, amount included. None of the three changes once the contribution's period is closed. |
| INV-D-08 | An in-kind contribution and its household expense reference the **same** transaction; no transaction is mirrored twice. |
| INV-D-09 | A `pot`-funded expense never drives the pot balance below zero (FR-M4-14), checked under `SELECT ... FOR UPDATE` on the household. |
| INV-D-10 | A chore assignment's `effort_points` equals the chore's weight **at assignment time**, not its current weight. |
| INV-D-11 | No member is assigned a chore whose `due_on` falls inside one of their absences. |
| INV-D-12 | A guest is never assigned a chore. |
| INV-D-13 | A credit card purchase's installment plan is all-or-nothing, identical in shape to the debts installment CHECK. |
| INV-D-14 | What a `credit_card_statement` calculated is never regenerated or edited once created. Only the figures confirmed by the bank (`confirmed_*`) are added afterwards. |
| INV-D-15 | A purchase or payment already folded into a generated statement, by its `counts_on`, cannot be deleted. One recorded after every statement that covers it was generated is in none of them. |
| INV-D-16 | `credit_card_payments` never write a row to `transactions` and never affect `expenses_minor` in any summary. |
