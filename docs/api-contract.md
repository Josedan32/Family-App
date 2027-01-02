# API Contract — Phase 1

Base path `/api/v1`. JSON in, JSON out. Errors as RFC 9457
`application/problem+json`. The OpenAPI document FastAPI generates from these
routes is the single source of truth for the web client — **the TypeScript
client is generated, never hand-written.**

Related: `docs/visibility-rules.md`, `docs/data-model.md`

---

## 1. Conventions

| Topic | Rule |
| ----- | ---- |
| Auth | `Authorization: Bearer <access_token>` on everything except `/auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/forgot-password`, `/auth/reset-password`. |
| Money in JSON | `{"amount_minor": 2000000, "currency": "COP"}`. Integers only. **Never a decimal, never a formatted string.** Formatting is the client's job. An amount sent goes up to 2^53 − 1; past that, `422`. |
| Dates | Financial dates `"2026-09-02"`. Timestamps RFC 3339 UTC `"2026-09-02T14:03:00Z"`. |
| Periods | `?period=2026-09` (a month) or `?from=&to=` (explicit dates). Boundaries computed in the household timezone. `422 invalid_period` when it is not a month. |
| Pagination | `?limit=` (default 50, max 200) `&cursor=`. Responses carry `next_cursor`, `null` when exhausted. **Never present on a summary response** (`visibility-rules.md` §3.1). |
| Idempotency | `Idempotency-Key` header honoured on all money-writing `POST`s. |
| Validation | `422` with `errors[]`, each naming `field` and `code`. |

### 1.1 Error shape

```json
{
  "type": "not_visible",
  "title": "No tienes acceso a esta información",
  "status": 403,
  "detail": null,
  "instance": "/api/v1/members/0193.../expenses"
}
```

`type` is a stable machine-readable slug. Clients branch on `type`, never on
`title` — titles are Spanish user-facing copy and will change.

### 1.2 Error catalogue

| `type` | Status | Meaning |
| ------ | :----: | ------- |
| `invalid_credentials` | 401 | Login failed. Identical for bad email and bad password. |
| `token_expired` | 401 | Access token expired; refresh. |
| `token_reused` | 401 | A rotated refresh token was used after its grace period. That session is revoked; the member's other devices are not. |
| `reset_link_invalid` | 400 | The password reset link expired, was used or cancelled, or never existed. Uniform across all of them. |
| `email_unavailable` | 503 | The API has no email configuration. Same answer for every address. |
| `not_visible` | 403 | Visibility denial. **Uniform across every denial reason.** |
| `forbidden_role` | 403 | The action requires a role the member lacks. |
| `not_found` | 404 | Resource absent, and its absence is not itself sensitive. |
| `already_in_household` | 409 | FR-M1-02. |
| `move_unconfirmed` | 409 | Someone removed from a household used the code of another one without `move`. |
| `open_family_loan` | 409 | The member has a family loan neither paid nor cancelled, and cannot move until it is. |
| `currency_mismatch` | 409 | The household to move to uses another currency. |
| `email_taken` | 409 | Registering with the email of an existing account. |
| `last_admin` | 409 | INV-R-01. |
| `member_inactive` | 409 | A chore, a new pledge, a new loan or a new household expense was given to someone removed from the household. |
| `derived_record` | 409 | FR-M2-05 — edit or delete a contribution-generated transaction. |
| `period_closed` | 409 | FR-M4-08. |
| `period_exists` | 409 | A period already exists for that month. |
| `photo_not_an_image` | 400 | The photo is not a JPEG, PNG or WebP `data:` URL, or its content is something else. |
| `photo_too_large` | 400 | The photo is over 250,000 characters. |
| `invite_required` | 403 | Registration is closed and no invitation code was sent. |
| `period_already_open` | 409 | Another period is open. Creating one and reopening one both wait until it is closed. |
| `invite_not_found` / `invite_expired` / `invite_exhausted` / `invite_revoked` | 400 | FR-M1-04. |
| `insufficient_pot` | 409 | FR-M4-14 — a pot-funded expense would overdraw the pot. |
| `no_open_period` | 409 | An in-kind contribution was requested with no open contribution period. |
| `immutable_field` | 409 | Amount or funding on an existing household expense. |
| `goal_used` | 409 | A goal marked as used takes no changes. Undo that first. |
| `goal_has_entries` | 409 | A savings goal with entries cannot be deleted. |
| `cycle_exists` | 409 | A chore cycle already starts on that date. |
| `duplicate_category` | 409 | Same name and kind already exists in the household, ignoring capitals. Archived ones count, and the title says so. |
| `system_category` | 409 | The category came with the app: it is not renamed or archived. |
| `weekday_taken` | 409 | The member already has an active gym routine on that weekday. |
| `session_in_progress` | 409 | The member already has another unfinished gym session. |
| `session_changed` | 409 | The gym session was saved from another screen after the `revision` sent. Nothing is written. |
| `unknown_exercise` | 422 | A gym routine or session names an exercise that is not in the catalog and is not the member's own. Uniform for both. |
| `invalid_period` | 422 | `period` is not a month written `YYYY-MM`. |
| `validation_error` | 422 | Field-level validation. |
| `notice_overdue` | 409 | An overdue payment's notice cannot be dismissed. |
| `rate_limited` | 429 | Carries `Retry-After`. |

---

## 2. Auth

| Method | Path | Notes |
| ------ | ---- | ----- |
| `POST` | `/auth/register` | `{email, password, display_name, invite_code?}` → `201` + token pair. Rate limited. With a code, creates the account and joins its household in one transaction; the `invite_*` errors create nothing. Without one, `403 invite_required` unless `REGISTRATION_OPEN` is on. The code is checked before the email. |
| `POST` | `/auth/login` | `{email, password}` → `200` + token pair. Rate limited, uniform failure. |
| `POST` | `/auth/refresh` | `{refresh_token}` → new pair. **Rotates**: the old token still renews the same session for 30 s after its first rotation, so simultaneous requests all succeed. After that, using it returns `token_reused` and revokes that session. Any token of a closed session returns `token_expired`. |
| `POST` | `/auth/logout` | Closes the session: revokes every refresh token of the presented one's session. |
| `POST` | `/auth/change-password` | `{current_password, new_password}` → `204`. Closes every session, cancels pending reset links and emails a notice. |
| `POST` | `/auth/forgot-password` | `{email}` → `202` with an empty body, always. The account is looked up after answering, so neither the answer nor its timing says whether it exists. At most 3 links per hour and 5 per day per account; past that, still `202` and nothing is sent. |
| `POST` | `/auth/reset-password` | `{token, new_password}` → `204`, or `400 reset_link_invalid`. The link works once, for 30 minutes. Same effects as a password change; a `422` does not spend the link. |
| `GET` | `/auth/me` | The user, their membership, role, household, and their own visibility settings. `personal_hub_enabled` says whether to show the personal hub; `welcome` is `pending`, `offered` or `done`. |
| `PUT` | `/me/welcome` | `{state: "done"}` → `204`. The caller's own; it never goes back. |

Access token TTL 15 min, refresh 30 days.

The two recovery routes are limited to 30 requests per minute each, counted
apart from sign-in so that using them up never blocks it.

Limits count per visitor. The web sends `X-Client-IP` with the visitor's address
and `X-Proxy-Secret` with `WEB_PROXY_SECRET`; an IPv6 visitor counts as their
/64 network. Without the right secret the address is ignored and the limit
counts by connection. The browser's own copies of both headers are dropped.

---

## 3. Household

| Method | Path | Role | Notes |
| ------ | ---- | ---- | ----- |
| `POST` | `/households` | any | `{name, currency?, timezone?}`. Creator becomes admin. Seeds categories and visibility settings. `409 already_in_household` if the user has one. |
| `GET` | `/households/current` | member | The caller's household with member list. |
| `PATCH` | `/households/current` | admin | `{name?, timezone?}`. The name loses the spaces around it and has 1 to 120 characters. **Currency is immutable** — changing it would reinterpret every stored amount. |
| `GET` | `/households/current/members` | member | Members with derived `age`, role, relationship, status. No finance data. |
| `PATCH` | `/households/current/members/{member_id}` | admin | `{role?, relationship?}`. `409 last_admin`. |
| `DELETE` | `/households/current/members/{member_id}` | admin | Deactivates (FR-M1-08). `409 last_admin`. See below. |
| `PATCH` | `/me/profile` | self | `{display_name?, photo_url?, birth_date?}`. `photo_url` is a JPEG, PNG or WebP as a base64 `data:` URL, never an address: `400 photo_not_an_image`, `400 photo_too_large`. |
| `GET` | `/me/export` | self | An `.xlsx` with one sheet per module that has something: the caller's own data and the shared records they can already see. Works without a household. `429 rate_limited` after 5 in an hour. Rules in `visibility-rules.md` §5.7. |
| `GET` | `/me/account/deletion` | self | What deleting the account would do, changing nothing: `{household_name, household, deletes, blocked_by}`. `household` is `none`, `left` (was removed from it), `stays`, `closes` (nobody is left, but someone who was there may keep things in it) or `deleted`. |
| `POST` | `/me/account/deletion` | self | `{password}`. Deletes the account at once, for good; `204`. `400 incorrect_password`, `409 last_admin` while others depend on the only administrator, `409 open_family_loan`, `429 rate_limited` after 5 tries in an hour. Rules in `visibility-rules.md` §5.8. |

**A removed member** gets `404 not_found` from every household route on their next
request, open sessions included. Nothing they recorded is deleted or renamed and
no total changes. They stay in the member list as `inactive` and in the periods
they pledged or paid into, but take no part in a new draw, a reassignment, a new
pledge, a new loan or a new household expense. The loans and expenses they already
had are still paid, corrected and deleted as before. The chores already dealt to
them stay theirs until an administrator reassigns them. With a new code they take up
the same membership again, and they may move to another household or create one.

### 3.1 Invites

| Method | Path | Role | Notes |
| ------ | ---- | ---- | ----- |
| `POST` | `/households/current/invites` | admin | `{role_granted, expires_in_days?, max_uses?}` → `{code, expires_at, ...}`. |
| `GET` | `/households/current/invites` | admin | Active and revoked codes. |
| `DELETE` | `/households/current/invites/{id}` | admin | Revokes. Irreversible. |
| `POST` | `/households/join/preview` | any | `{code}` → what joining would do, and changes nothing: `{household_name, moves, current_household_name?, closes_current, goes, stays, new_categories, blocked_by?}`. `goes` and `stays` are counts of the caller's own records. `blocked_by` is the `{type, title}` joining would answer. Same `invite_*` errors and same limit as joining. |
| `POST` | `/households/join` | any | `{code}` → membership. Rate limited hard: this endpoint is the household's front door. For whoever already has an account; a new one sends the code to `/auth/register`. `move: true` leaves the current household, see below. |

---

**Moving.** With `move`, the same code takes someone from one household to another
in one transaction. Without it, `409 already_in_household`.

- **Goes along**: movements, recurring rules, cards, debts, savings, budgets, the
  plan, gym, travel, lists, areas, notes and the log of notices. Categories are matched by kind and name,
  and the ones in use that are missing are created in the new household.
- **Stays**: the pot, household expenses, chores and family loans. The movement
  each of them wrote stays too, and a manual copy of it goes along, so neither
  ledger changes. Coming back drops the copies.
- Everything arrives `private`.
- Refused with `currency_mismatch`, `open_family_loan`, or `last_admin` when other
  people would be left with no administrator.
- A household left empty has its codes revoked, so nobody can enter it again.

### 3.2 Modules

Which modules of the app the caller sees.

| Method | Path | Notes |
| ------ | ---- | ----- |
| `GET` | `/modules` | `{modules: [{key, scope: personal\|household, enabled, can_edit}]}`, in the order of the settings. Without the personal ones while `personal_hub_enabled` is off. |
| `PUT` | `/modules/{key}` | `{enabled}` → `204`, also when repeated. `403 forbidden_role` for a household module without being an administrator. `404` for an unknown key, or a personal one without the hub. |

- **Personal**, each person's own: `finances`, `savings`, `debts`, `cards`,
  `budgets`, `loans`, `gym`, `travel`, `lists`, `notes`. Nobody else learns what someone turned off.
- **Household**, for everyone: `pot`, `chores`. Only an administrator switches them.
- Home, the household and the settings are not modules and are never off.
- Off is presentation only: every endpoint answers the same, and no figure,
  record or permission changes. Recurring movements are still created.
- The notices of `cards`, `debts` and `budgets` wait while their module is off, in
  the app and by email. One missed is not made up later; one still in force
  comes back.

## 4. Categories

| Method | Path | Role | Notes |
| ------ | ---- | ---- | ----- |
| `GET` | `/categories?kind=income\|expense&include_archived=false` | member | Household categories. |
| `POST` | `/categories` | all but guest | `{kind, name, icon?}`. The name loses the spaces around it and has 1 to 60 characters. `409 duplicate_category`. |
| `PATCH` | `/categories/{id}` | admin | `{name?, icon?}`. A category of the app changes only its icon: a name on one is `409 system_category`. `409 duplicate_category`. |
| `DELETE` | `/categories/{id}` | admin | Archives, never deletes (FR-M2-02). Movements keep it, and so does a budget with a limit. `409 system_category`. |

---

## 5. Personal finance — own data

These operate on the caller's own ledger. No visibility resolution applies;
a member always sees their own data in full.

| Method | Path | Notes |
| ------ | ---- | ----- |
| `GET` | `/me/transactions?kind=&category_id=&from=&to=&limit=&cursor=` | |
| `POST` | `/me/transactions` | `{kind, category_id, amount_minor, occurred_on, note?}`. Owner is always the caller (FR-M2-03). |
| `PATCH` | `/me/transactions/{id}` | `409 derived_record` if `source <> 'manual'`. Both writes also take `plan_line_id`, `plan_month` (`YYYY-MM`) and `subcategory_id`, and the caller's own rows answer with `plan_line`, `plan_month` and `subcategory`. `422 plan_line_mismatch` when the line does not take it that month, `422 subcategory_mismatch`. A card purchase takes the same three; `422 purchase_not_planned` in installments, which count when the card is paid. |
| `DELETE` | `/me/transactions/{id}` | Same. |
| `GET` | `/me/recurring-rules` | The caller's own, the next one first and the paused ones last: `{id, kind, categories, amount_minor, currency, name, note, payment_method, frequency, starts_on, next_on, is_active}`. |
| `PATCH` | `/me/recurring-rules/{id}` | Only the fields sent: `amount_minor`, `category_ids`, `name`, `note`, `payment_method`, `frequency` (`monthly`, `biweekly`), `next_on`. A null `name` or `note` takes it away. Changes no movement. Another `next_on` becomes the day that repeats; `422 next_date_in_the_past` before today. |
| `POST` | `/me/recurring-rules/{id}/pause`, `/me/recurring-rules/{id}/resume` | The rule. Resuming goes on from today and fills nothing. Both can be repeated. |
| `DELETE` | `/me/recurring-rules/{id}` | `204`. Its movements stay. |
| `GET` | `/me/savings-goals` | Each with derived `balance_minor` and `progress`. |
| `POST` | `/me/savings-goals` | `{name, target_amount_minor, target_date?}`. |
| `PATCH` | `/me/savings-goals/{id}` | Any of `{name, target_amount_minor, target_date, priority}`, and only the ones sent; a null `target_date` takes it away. `409 goal_used`. |
| `DELETE` | `/me/savings-goals/{id}` | `204`. `409 goal_has_entries` if it has any: delete them first. |
| `POST` | `/me/savings-goals/{id}/entries` | `{kind, amount_minor, occurred_on, note?}`. |
| `DELETE` | `/me/savings-goals/{id}/entries/{entry_id}` | `204`. A withdrawal takes its "Retiro de ahorro" income row with it. `409 goal_used`. |
| `GET` | `/me/debts` | Each with derived `outstanding_minor`. |
| `POST` | `/me/debts` | `{creditor_type, creditor_label, principal_minor, annual_interest_rate?, due_day?}`. |
| `PATCH` / `DELETE` | `/me/debts/{id}` | |
| `POST` | `/me/debts/{id}/payments` | `{amount_minor, paid_on, note?}`. Flips status to `paid` at zero. |
| `DELETE` | `/me/debts/{id}/payments/{payment_id}` | Reopens the debt if it was `paid`. |
| `GET` / `POST` | `/me/credit-cards` | Each with `latest_statement` and the derived `outstanding_minor` and `remaining_minimum_minor` (left to pay today), `current_cycle_balance_minor` (new charges only), `deferred_minor` (installment capital not due yet), `available_minor`, `credit_used_ratio`, `total_debt_minor`, `next_cutoff_on`, `next_statement_minor` and `payment_due_on` (the bank's when confirmed). `POST` also takes `minimum_method?`, `interest_from_purchase?`, `advance_rate_monthly_pct?`, `management_fee_minor?` and the face of the card, `network?` (`visa`, `mastercard`, `amex`), `last_four?` and `expires?` (`MM/YY`); the full number is never accepted. Rules in `data-model.md` §8D. |
| `POST` | `/me/credit-cards/quote` | `{card_id, amount_minor, kind?, purchased_on, installments_total?}` → `{monthly_rate_pct, installments: [{number, due_on, capital_minor, interest_minor, total_minor}], total_interest_minor, total_minor, currency}`. Writes nothing. |
| `GET` | `/me/credit-cards/{id}` | Adds `purchases` (each with `kind`, `monthly_rate_pct`, `remaining_minor`, `installments_billed`), `payments`, `statements`. Each statement has a `breakdown` of what its cycle added: `spent_minor` by `categories` (largest first, with `share_bp`), and `bank_minor`, its `interest_minor` plus `fees_minor`. It is null when the recorded entries do not explain the statement, and it leaves out payments and the balance before it, so it need not match the total. |
| `PATCH` | `/me/credit-cards/{id}` | Any of the card's terms, and `status`. Applies from the open cycle on. `409 credit_card_has_balance` if cancelled with debt. |
| `PUT` | `/me/credit-cards/{id}/statements/{statement_id}/bank-figures` | `{minimum_payment_minor, total_payment_minor, payment_due_on, billed_next?}` → the card. `billed_next` lists the entries dated by the cut-off that the bank left for the next statement. The calculated figures stay. `409 statement_not_latest`. |
| `DELETE` | `/me/credit-cards/{id}` | `409 credit_card_has_activity` if purchases or payments exist. |
| `POST` | `/me/credit-cards/{id}/purchases` | `{description, amount_minor, purchased_on, category_id?, kind?, installments_total?}`: the server works out the plan with the card's rate. With `installment_amount_minor` and `first_installment_on` as well, it is stored as sent, with no rate. |
| `DELETE` | `/me/credit-cards/{id}/purchases/{purchase_id}` | `409 purchase_already_billed` if folded into a generated statement. |
| `POST` | `/me/credit-cards/{id}/payments` | `{amount_minor, paid_on, note?, settles_all?}` → the card with its figures already lowered; `latest_statement` never changes. Feeds `debt_payments_minor`, not `expenses_minor`. `settles_all` ends every plan: `409 payoff_amount_too_low` below `total_debt_minor`. |
| `DELETE` | `/me/credit-cards/{id}/payments/{payment_id}` | `409 payment_already_billed` if folded into a generated statement. |

**Recurring movements.** `POST /me/transactions` with `is_recurring` and
`frequency` `monthly` or `biweekly` also creates the rule. So does a `PATCH` that
sends `is_recurring: true`, when the movement has no rule yet. A movement of the
caller's own carries `recurring_rule_id` and `recurring_on`; `recurring_on` alone
means that its rule was deleted. Editing or deleting it changes only itself.
Someone else's rule answers `404 not_found`, like one that does not exist.

### 5.1 Personal hub

Every member has it, whatever their role, and each one reads and writes only
their own data. While `users.personal_hub_enabled` is off for someone, every
route here answers them `404 not_found`.

| Method | Path | Notes |
| ------ | ---- | ----- |
| `GET` | `/me/hub/access` | `{enabled: true}`. |
| `GET` | `/me/hub/finance-overview?period=YYYY-MM` | The whole finance page in one read: `summary` (same body as `/me/monthly-summary`), `categories` (by primary category, tail grouped as "Otras"), `months` (six, ending in `period`), `budgets`, `uncategorized_card_minor`, `category_usage`. `422` for a malformed period. |
| `GET` | `/me/hub/upcoming` | `{items: [{kind: debt\|card\|recurring, source_id, name, due_on, amount_minor, currency, category, frequency, overdue}]}`, by date: overdue debts and cards, then what falls due in 30 days. A recurring expense is an active rule on its `next_on`, with `source_id` the id of the rule. |
| `PUT` | `/me/hub/budgets/{category_id}` | `{amount_minor}` → creates or replaces the monthly limit. `422` for an income category. |
| `DELETE` | `/me/hub/budgets/{category_id}` | `204`, whether or not there was a limit. |
| `GET` | `/me/hub/plan?period=YYYY-MM` | The month of the plan: `starts_month` (null without a plan), `sections` (each with `kind`, `total_minor` and `lines`), `unplanned` movements, `left_minor`, `done_count`, `total_count`, `pending_minor` and `next`. A line's `source` is `plan`, `debt`, `card` or `goal`; only the first is changed here. Every amount is worked out by the server. Rules in `data-model.md` §8D2. |
| `POST` | `/me/hub/plan/start` | `{period, lines: [{kind, name, amount_minor, …, recurring_rule_id?}]}` → `201`, the month. `409 plan_exists`. |
| `POST` | `/me/hub/plan/preview` | `{period, income_minor, out_minor: [...]}` → `{left_minor, debts_minor, currency}`. Writes nothing. |
| `POST` | `/me/hub/plan/lines` | `{section_id, starts_month, name, amount_minor, due_day?, ends_month?, months?, category_id?, subcategory_id?, goal_id?, counts_next_month?, is_reserved?, recurring_rule_id?}` → `201 {id}`. With a rule, the rule is paused and its movements of those months go to the line. `422 debt_section`, `422 plan_category_required`, `422 plan_months`. |
| `PUT` | `/me/hub/plan/lines/{id}` | The whole line, plus `period` and `scope` (`onward`, `only`) → `{id}`, which may be new: the months before keep the old one. |
| `DELETE` | `/me/hub/plan/lines/{id}?period=YYYY-MM` | `204`. From that month on. Its movements stay. |
| `PUT` | `/me/hub/plan/sections` | `{sections: [{id?, name, kind}]}`, all of them in order. `409 last_section` without one of each kind, `409 section_in_use`. |
| `PUT` | `/me/hub/plan/movements/{transaction\|card_purchase}/{id}` | `{plan_line_id, period?}` → `204`. Places a movement in a line, derived ones included; null takes it out. |
| `GET` / `POST` | `/me/hub/plan/subcategories` | The caller's own. `{category_id, name}`; `409 duplicate_subcategory`. |
| `PATCH` / `DELETE` | `/me/hub/plan/subcategories/{id}` | `{name}`. Deleting keeps the category of what had it. |
| `GET` | `/me/hub/notices` | `{notices: [...]}`, most urgent first, without the dismissed ones. Each has `key`, `kind` (`card_payment`, `debt_installment`, `budget`), `state` (`overdue`, `soon`, `exceeded`, `near`), `subject_id` (the card, the debt, the category or the plan line), `name`, `due_on`, `days_left` and `can_dismiss`. No amounts. Payments warn from 5 days before, budgets from 80 %. A category with a line in the plan warns once, through the line. |
| `POST` | `/me/hub/notices/dismiss` | `{key}` → `204`, also when repeated. `409 notice_overdue` for an overdue payment; one dismissed earlier comes back when it is overdue. `404` for a key that is not the caller's. |
| `GET` / `PUT` | `/me/hub/notices/settings` | `{emails_enabled}`. Off by default. |
| `GET` | `/me/hub/travel/places` | All of them, as they were added: `{id, status, country_code, city, latitude, longitude, year}`. |
| `POST` | `/me/hub/travel/places` | `201`. `status` (`visited`, `wish`, `home`) and `country_code`; `city`, `latitude`, `longitude` and `year` are optional. `409 wish_repeated`, `422 invalid_year`, `422 too_many_places` past 1,000. |
| `PATCH` | `/me/hub/travel/places/{id}` | Only `status` and `year`, and only the ones sent; a null `year` takes it away. `409 wish_repeated`, `422 invalid_year`. |
| `DELETE` | `/me/hub/travel/places/{id}` | `204`. |
| `GET` | `/me/hub/lists` | All of them with everything in them: `{id, name, kind, icon, currency, to_buy_minor, groups, items}`. Each group: `{name, todo_minor, done_minor}`, with a null `name` for what has none. `?except={item_id}`, repeatable, leaves things out of both the items and the totals: the web hides what it is about to delete while it can still be undone. Each item: `{id, name, group_name, price_minor, priority, url, note, status, done_at, transaction_id, card_purchase_id}`. |
| `POST` | `/me/hub/lists` | `{name, kind, icon}` → `201`. `kind` is `buy`, `watch` or `plain`. `422 too_many_lists` past 100. |
| `PATCH` | `/me/hub/lists/{id}` | `name` and `icon`, only the ones sent. The kind does not change. |
| `DELETE` | `/me/hub/lists/{id}` | `204`, with everything in it. |
| `POST` | `/me/hub/lists/{id}/items` | `{items: [{name, group_name?, price_minor?, priority?, url?, note?, status?}]}`, from 1 to 200, all or none → `201`, the new items in the same order. `422 not_for_this_list`, `422 too_many_items` past 1,000. |
| `PATCH` | `/me/hub/lists/{id}/items/{item_id}` | Only the fields sent; null clears the optional ones. Also `transaction_id` or `card_purchase_id`, one at a time. `422 not_for_this_list`. |
| `DELETE` | `/me/hub/lists/{id}/items/{item_id}` | `204`. |
| `GET` | `/me/hub/areas` | `[{id, name, icon}]`, in their order. |
| `POST` | `/me/hub/areas` | `{name, icon}` → `201`. `422 too_many_areas` past 50. |
| `PATCH` | `/me/hub/areas/{id}` | `name` and `icon`, only the ones sent. |
| `DELETE` | `/me/hub/areas/{id}` | `204`. Its pages stay, without area and one inside another as they were. |
| `GET` | `/me/hub/notes` | Every page outside of the trash, in the order of its siblings: `[{id, title, icon, excerpt, parent_id, area_id, position, pinned, edited_at}]`. Never the whole text. `?q=`, up to 200 characters, searches the title and the text. |
| `POST` | `/me/hub/notes` | `{id?, title?, icon?, content?, area_id?, parent_id?, pinned?, block_in_parent?}` → `201 {note, parents}`. `422 too_many_notes` past 2,000, `422 notes_full` past 10 MB, `422 too_many_levels` past 20. |
| `GET` | `/me/hub/notes/{id}` | `{id, title, icon, content, parent_id, area_id, position, pinned, edited_at}`. |
| `PATCH` | `/me/hub/notes/{id}` | `title`, `icon`, `content` and `pinned`, only the ones sent → the whole page. With any of the first three, `edited_at` is required: `409 note_changed` when it is not the saved one. `422 invalid_note_content`, `422 note_too_long` past 500 KB, `422 page_not_inside`, `422 notes_full`. |
| `DELETE` | `/me/hub/notes/{id}` | To the trash, with what is inside → `{note: null, parents}`. |
| `POST` | `/me/hub/notes/{id}/move` | `{parent_id?, area_id?, position?}` → `{note, parents}`. `422 page_inside_itself`, `422 too_many_levels`. |
| `POST` | `/me/hub/notes/{id}/duplicate` | `{id}`, the one of the copy → `201 {note, parents}`. |
| `GET` | `/me/hub/notes/trash` | `[{id, title, icon, deleted_at, pages_inside}]`, one for each time something was deleted. |
| `POST` | `/me/hub/notes/{id}/restore` | From the trash → `{note, parents}`. |
| `DELETE` | `/me/hub/notes/{id}/permanent` | `204`. Only what is in the trash. |

#### Travel places

- Someone else's id answers `404 not_found`, like one that does not exist.
- Saving a `home`, new or edited, turns the one before into `visited` in the same
  transaction.
- Only a `visited` place has a `year`, from 1900 to the current one of the
  household. One that stops being `visited` loses it.
- Coordinates go together and need a `city`. They are kept with four decimals.
- A wish is not repeated for the same country and city, ignoring capitals. Visits
  can be: each one is a trip.

#### Lists

- Someone else's list, item, movement or card purchase answers `404 not_found`,
  like one that does not exist. So does a movement that is not an expense, or that
  another module wrote.
- `price_minor`, `priority` and the two links go only in `buy`, and `doing` only in
  `watch`: otherwise `422 not_for_this_list`.
- `done_at` is set by the server on reaching `done`, and cleared on leaving it.
- What was added last goes first. What came in one call keeps its order.
- Marking something as bought records no expense. The web creates the movement with
  the usual endpoint, once the person confirms it, and then sends its id here.
  Linking one takes the place of the one before.

#### Areas and notes

- Someone else's page or area answers `404 not_found`, like one that does not
  exist, also as the parent, the area, a block or a mention of a page of one's own.
- `content` is the document of the editor, as JSON, with a `version` of its format.
  The API checks it against a closed list of blocks, marks and attributes
  (`family_api/note_document.py`), refuses what is not in it and drops nothing.
- `parent_id` says where a page is. The `pageBlock` in the text of its parent only
  shows it, so a page without one is still in the tree. A `pageBlock` is of a page
  directly inside, and goes once; a `pageMention`, of any page of theirs.
- Saving a text where the block of a page is gone sends that page to the trash, and
  saving it again with the block brings it back. Never after a `409`.
- Moving, deleting, restoring, copying or creating a page changes the text of its
  parents, and `parents` brings each one with its new `content` and `edited_at`, so
  an open screen can go on. With `block_in_parent: false`, the screen that creates
  the page writes the block itself.
- A page inside another has the area of the one at the top. `position` counts the
  other siblings; without it, the page goes last.
- Restoring brings back what was deleted in the same action, to its place. Without
  its parent, to the top of its area. What has been in the trash for more than 30
  days goes when the trash is read or a page is created.
- `edited_at` is the version of the page. It changes with the title, the icon or the
  content, never by moving or pinning. `409 note_changed` writes nothing, so the
  screen can ask which version stays.
- Repeating a creation with the same `id` answers the page as it is saved and
  creates nothing.
- The search ignores accents and capitals, and reads `%` and `_` as letters. Pages
  with it in the title go first, and `excerpt` is the piece of text where it is.

#### The daily email

`POST /internal/notices/send`, with the header `X-Job-Secret`, emails everyone
who asked for it and answers counts only: `{sent, skipped, failed}`. Without the
right `NOTICES_JOB_SECRET` it answers the `404` of a route that does not exist.
The web calls it from `/api/cron/notices`, which Vercel starts at 12:00 and
14:00 UTC with `CRON_SECRET`; the second run covers a failure of the first.

- **It first creates the recurring movements that are due**, with each household's
  date, so the notices count them. It does so even when email is not configured.
  Every date missed since the last run gets its movement, with its own date. Two
  runs at once create each one once. A rule that fails is logged without its data,
  stays due for the next run, and stops neither the others nor the emails. Paused
  rules and inactive members create nothing.
- At most one email a day per person, with everything pending. No amounts.
- The subject is "Tienes un pago por vencer" only when a payment is still
  coming; with just overdue payments or budgets it is "Tienes avisos pendientes
  en Family Hub".
- Payments: 5 days before, 1 day before and once overdue. Budgets: only when
  exceeded, once a month per category. A stage missed one day is not made up:
  the next email carries the stage in force.
- Dismissing a notice hides it in the app only.
- At most 60 emails per run; whoever does not fit counts as `failed`.

### 5.2 Gym

Under `/me/hub/gym`, with the rules of §5.1. Someone else's id answers
`404 not_found`, like one that does not exist. Weights are integer grams;
weekdays go from 0 (Monday) to 6.

| Method | Path | Notes |
| ------ | ---- | ----- |
| `GET` | `/me/hub/gym/exercises` | `{catalog, custom}`: the whole catalog, and the member's own active exercises. `drawing` names the picture files the web serves, or is `null`; `poses` is 2 with a start and a finish. |
| `GET` | `/me/hub/gym/exercises/{ref}` | One exercise for its own page: names in Spanish only, muscles, `drawing`, `poses`, `instructions` and `tips` (empty lists when there are none). `ref` is a catalog key or the id of one of the member's own, archived or not. |
| `GET` | `/me/hub/gym/exercises/{ref}/progress` | `{measured_by, sessions, records}`, see below. |
| `GET` | `/me/hub/gym/exercises/{key}/guide` | `{instructions, tips}` of a catalog exercise, in Spanish. `404` if it has none. Kept for the previous web. |
| `POST` | `/me/hub/gym/exercises` | Creates one of their own. |
| `PATCH` | `/me/hub/gym/exercises/{id}` | Only the fields sent. `404` if archived. |
| `DELETE` | `/me/hub/gym/exercises/{id}` | Archives it. The routines that use it keep it. |
| `GET` | `/me/hub/gym/routines` | Active ones with their exercises, Monday first, those without a day last. Each exercise carries its `name`, `measure` and `equipment`, and `last_time`: `{performed_on, sets}` with the sets done the last time it was trained, in any routine or in none, or `null`. |
| `PUT` | `/me/hub/gym/routines/{id}` | Creates or replaces the whole routine; the client generates the id. All or nothing. `422 unknown_exercise`, `409 weekday_taken`, `404` if archived. |
| `DELETE` | `/me/hub/gym/routines/{id}` | Archives it and frees its day. |
| `GET` | `/me/hub/gym/sessions?cursor=&limit=` | The finished ones, newest first, without their sets: `exercise_count` and `done_sets`. The cursor of `/me/transactions`. |
| `GET` | `/me/hub/gym/sessions/active` | The unfinished one, or `null`. |
| `GET` | `/me/hub/gym/sessions/{id}` | One, whole. |
| `PUT` | `/me/hub/gym/sessions/{id}` | Creates or replaces the whole session; the client generates the id. All or nothing. `409 session_changed`, `409 session_in_progress`, `422 unknown_exercise`, `404` for a `routine_id` that is not the member's. |
| `DELETE` | `/me/hub/gym/sessions/{id}` | `204`. Deletes it. |
| `GET` | `/me/hub/gym/progress?weeks=12` | `{weeks, records}`, see below. `weeks` goes from 1 to 52. |
| `GET`, `PUT` | `/me/hub/gym/settings` | `{weight_unit}`: `lb` (the default) or `kg`. |

**The sets of a routine.** Each exercise has `planned_sets`, a list of
`{kind, target_min, target_max, weight_g, to_failure}`; that is the plan. `sets`,
`target_min`, `target_max`, `failure_sets` and `start_weight_g` sum it up for a
client that does not know the list. A `PUT` without `planned_sets` comes from one
of those, and must not flatten what it cannot see:

- Each line takes the sets of the stored line of the same exercise that looks
  most like it, so they follow it when it is moved and are copied when it is
  duplicated.
- With another `sets`, the last one is repeated or sets go from the end.
- A range or a weight that is not the one of the summary goes to every set, and
  another `failure_sets` marks the last ones.
- An exercise that was not there gets `sets` equal ones.

An archived exercise can stay in a routine that already has it, but cannot be
added to another. A session accepts archived routines and exercises: it may have
been trained earlier, without a connection.

**Saving a session.** The body carries the `revision` last known, `0` for one
that was never saved. When it is not the current one the answer is
`409 session_changed`, except when the content is what is already stored: that
is `200` with the current revision, because the answer to the first time may
have been lost. So after a request without an answer, a client repeats that same
content before sending anything newer. A `revision` above `0` for a session that
no longer exists is `404`: it was deleted from another screen.

`performed_on` is the day of `started_at` in the household's timezone.

A whole session also carries, worked out on read:

- `last_time` of each exercise: the time before this session.
- `estimated_1rm_g` of each exercise: Epley over its done working sets of 1 to
  12 reps, or `null`.
- `records`, empty until it is finished: one entry per exercise that broke any,
  with all of them in `bests`. The set of the entry itself is the first of those,
  for the previous web.

**Progress.** Worked out on read, in `services/gym_progress.py`. Only done
`working` sets of finished sessions count: no warm-up, no drop set.

- **Sets per muscle:** 1 for each primary muscle and 0.5 for each secondary one.
  Weeks go from Monday to Sunday by `performed_on`, and one without training
  comes with zeros.
- **Estimated 1RM:** `weight × (1 + reps / 30)` from 1 to 12 reps, in whole grams;
  with one rep, the weight lifted. `null` beyond.
- **Records,** each `kind` on its own: `weight`, the heaviest lifted, whatever its
  reps; `one_rep_max`, the best estimate; `reps`, the most with one same weight,
  or with none; `seconds`, the longest. A set breaks one when it beats what there
  was before that session. The first time of anything, a weight never used
  before included, breaks none.
- `records` of `/progress` are the ones broken in those weeks, newest first, at
  most 20 entries. `records` of an exercise are the ones that stand today, with
  their date.
- `measured_by` tells what to follow: `weight`, `reps` when it was never trained
  with weight, or `seconds`. `sessions` carries the `best` set of each time (the
  heaviest, then the most reps), its `estimated_1rm_g` and its `sets`.

---

## 6. Personal finance — another member's data

**Every route here resolves visibility** (`docs/visibility-rules.md` §4.1). The
response type depends on the resolved level, and the OpenAPI schema declares
the union.

| Method | Path | `FULL` | `SUMMARY` | `NONE` |
| ------ | ---- | ------ | --------- | ------ |
| `GET` | `/members/{id}/income?period=` | Transaction list | `{period, total_minor, currency}` | `403 not_visible` |
| `GET` | `/members/{id}/expenses?period=` | Transaction list | `{period, total_minor, currency}` | `403 not_visible` |
| `GET` | `/members/{id}/savings` | Goals with balances | `{total_balance_minor, currency}` | `403 not_visible` |
| `GET` | `/members/{id}/debts` | Debts with outstanding | `{total_outstanding_minor, currency}` | `403 not_visible` |
| `GET` | `/members/{id}/credit-cards` | Credit cards with outstanding | `{total_outstanding_minor, currency}` | `403 not_visible` |

At `FULL`, each card has the same fields as in `/me/credit-cards`. The summary
stays one number: what is left to pay across the cards.

`/members/{id}/debts`'s `total_outstanding_minor` now sums both `debts` and
`credit_cards` — same visibility module (`debts`), one figure.

The summary payload has a **fixed shape** — same fields whether the member has
one record or a thousand — and carries no count, no dates beyond the period
bounds, and no `next_cursor`.

A member with no data returns `total_minor: 0`. A private member returns `403`.
These are never confusable (`visibility-rules.md` §3.2).

---

## 7. Loans between members

Visible in full to both parties regardless of settings (FR-M2-16). To a third
member, resolved against the **borrower's** `debts` setting.

| Method | Path | Notes |
| ------ | ---- | ----- |
| `GET` | `/loans?role=lender\|borrower\|all&status=` | Loans the caller may see. Each carries `outstanding_minor` and the caller's `perspective` (`"lender"` or `"borrower"`). |
| `POST` | `/loans` | `{lender_member_id, borrower_member_id, amount_minor, lent_on, due_on?, note?}`. The caller must be one of the two parties. Neither may be a guest or have been removed: `409 member_inactive`. |
| `GET` | `/loans/{id}` | |
| `POST` | `/loans/{id}/payments` | `{amount_minor, paid_on}`. **Either party may record** (FR-M2-14). Advances status. |
| `DELETE` | `/loans/{id}` | Cancels. **Lender only** (FR-M2-14). |

---

## 8. Household contribution

| Method | Path | Role | Notes |
| ------ | ---- | ---- | ----- |
| `GET` | `/contribution-periods?status=` | member | |
| `POST` | `/contribution-periods` | admin | `{period_month, goal_amount_minor}`. `409 period_exists` for a repeated month, `409 period_already_open` if another period is open. |
| `GET` | `/contribution-periods/current` | member | Target, collected, percentage, and per-member contributed vs pledged (FR-M4-04). **Always visible to all members** (FR-M4-07). |
| `PATCH` | `/contribution-periods/{id}` | admin | `{goal_amount_minor?}`. `409 period_closed`. |
| `POST` | `/contribution-periods/{id}/close` | admin | |
| `POST` | `/contribution-periods/{id}/reopen` | admin | No-op if already open. `409 period_already_open` if a different period is currently open — close it first. |
| `PUT` | `/contribution-periods/{id}/pledges` | admin | `{pledges: [{member_id, expected_amount_minor}]}`. Replaces the set. A removed member can only keep the pledge they had: `409 member_inactive`. |
| `POST` | `/contribution-periods/{id}/contributions` | member | `{amount_minor, paid_on, note?}`. **Creates the mirrored expense atomically** (FR-M4-05). `409 period_closed`. |
| `PATCH` | `/contributions/{id}` | owner or admin | `{amount_minor?, paid_on?, note?, category_ids?}`. Updates the contribution and its mirrored expense atomically. One with `in_kind: true` also updates its household expense and ignores `category_ids`, which are changed in the household expense. `409 period_closed`. |
| `DELETE` | `/contributions/{id}` | owner or admin | Deletes contribution and its mirrored expense atomically (FR-M4-06). One with `in_kind: true` also deletes its household expense, and gives `409 period_closed` in a closed period. |

Response for `/contribution-periods/current`:

```json
{
  "period_month": "2026-09-01",
  "status": "open",
  "goal_amount_minor": 2000000,
  "collected_minor": 1900000,
  "progress": 0.95,
  "currency": "COP",
  "members": [
    { "member_id": "...", "display_name": "Papá",
      "pledged_minor": 1000000, "contributed_minor": 1000000 },
    { "member_id": "...", "display_name": "Mamá",
      "pledged_minor": 600000, "contributed_minor": 600000 },
    { "member_id": "...", "display_name": "Daniel",
      "pledged_minor": 400000, "contributed_minor": 300000 }
  ]
}
```

---

## 9. Visibility settings

| Method | Path | Notes |
| ------ | ---- | ----- |
| `GET` | `/me/visibility` | The caller's four settings. |
| `PUT` | `/me/visibility` | `{income, expenses, savings, debts}`. **Self only** (FR-M3-06) — there is deliberately no route to set another member's visibility, for any role. |

The `GET` response also carries `disclosures`, the Spanish copy the settings
screen must render (contributions and member-paid household expenses are always
visible), so the disclosure text lives with the rules rather than drifting in
the frontend.

---

## 10. Dashboard

| Method | Path | Notes |
| ------ | ---- | ----- |
| `GET` | `/dashboard?period=` | Phase 1 dashboard (FR-D1-01). |

```json
{
  "period": "2026-09",
  "currency": "COP",
  "household": {
    "household_ledger_expenses_by_category": [
      { "category_name": "Mercado", "amount_minor": 850000 }
    ]
  },
  "contribution": { "goal_amount_minor": 2000000, "collected_minor": 1900000, "progress": 0.95 },
  "pot": { "collected_minor": 1900000, "spent_minor": 850000, "balance_minor": 1050000 },
  "members": [
    {
      "member_id": "...", "display_name": "Papá", "relationship": "Padre",
      "photo_url": null,
      "income": { "level": "summary", "total_minor": 3000000 },
      "expenses": { "level": "summary", "total_minor": 2100000 },
      "savings": { "level": "public", "total_minor": 900000 },
      "debts": { "level": "private" }
    }
  ]
}
```

Note the shape: a `private` module carries **`level` and no figure at all** —
not `null`, not `0`. A member with everything private renders as name, photo
and relationship only (FR-D1-03).

`household` carries shared money only. There is no total of members' incomes,
expenses or savings (`visibility-rules.md` §6).

---

## 11. Household ledger

Always visible to every household member (FR-M4-15). No visibility resolution.

| Method | Path | Role | Notes |
| ------ | ---- | ---- | ----- |
| `GET` | `/household-expenses?period=&funding=&category_id=` | member | The household's own ledger. |
| `POST` | `/household-expenses` | member | See below. |
| `PATCH` | `/household-expenses/{id}` | see below | Any of `category_id`, `occurred_on`, `name` and `note`, and only the ones sent; a null `name` or `note` takes it away. The payer's mirrored expense and the in-kind contribution change in the same transaction; the contribution keeps its period. **Amount and funding are immutable** — changing either would silently rewrite the pot balance and, for member-funded rows, someone's personal ledger. Delete and re-create instead. |
| `DELETE` | `/household-expenses/{id}` | see below | Removes the expense, its mirrored transaction and any in-kind contribution, atomically. |
| `GET` | `/household-expenses/pot` | member | `{balance_minor, collected_minor, spent_minor, currency}`. All derived (FR-M4-13). |

A pot-funded expense is corrected by any member except a guest; one that a
member paid, only by them or an admin. Anyone else gets `403 forbidden_role`.
One that counted as a contribution gives `409 period_closed` to an edit or a
delete once that contribution's period is closed.

Create request:

```json
{
  "category_id": "...",
  "amount_minor": 1200000,
  "occurred_on": "2026-09-03",
  "note": "Arriendo septiembre",
  "funding": "pot",
  "paid_by_member_id": null,
  "counts_as_contribution": false
}
```

- `funding: "pot"` → `paid_by_member_id` must be absent. Rejected with
  `409 insufficient_pot` if it would overdraw the pot (FR-M4-14).
- `funding: "member"` → `paid_by_member_id` required, and **must be the
  caller** unless the caller is an admin. Writes the mirrored personal expense
  atomically (FR-M4-11).
- `counts_as_contribution: true` → valid only with `funding: "member"` and an
  open contribution period. Creates an in-kind `Contribution` pointing at the
  **same** transaction (FR-M4-12). Rejected with `409 no_open_period` otherwise.

Response includes `expense_transaction_id` and `contribution_id` (null when not
in kind) so a client can navigate between the three surfaces.

---

## 12. Debt installments

No new endpoints. The three optional fields join the existing debt payloads.

`POST /me/debts` and `PATCH /me/debts/{id}` accept:

```json
{
  "installments_total": 12,
  "installment_amount_minor": 100000,
  "first_installment_on": "2026-10-15"
}
```

All three together or all three absent — `422 validation_error` otherwise
(FR-M2-17). `DebtResponse` gains four **derived** fields (FR-M2-18):

```json
{
  "installments_total": 12,
  "installments_paid": 2,
  "installments_remaining": 10,
  "next_installment_on": "2026-12-15",
  "next_installment_amount_minor": 100000,
  "is_overdue": false
}
```

They are `null` on a debt with no plan.

---

## 13. Chores (Phase 3)

Visible to the whole household (FR-M8-15). No visibility resolution.

| Method | Path | Role | Notes |
| ------ | ---- | ---- | ----- |
| `GET` | `/chores?include_archived=false` | member | |
| `POST` | `/chores` | **admin** | `{name, description?, frequency, effort_points}`. Effort weight is the currency of fairness, so only admins price it (FR-M8-03). |
| `PATCH` | `/chores/{id}` | **admin** | Changing `effort_points` never rewrites existing assignments (FR-M8-04). |
| `DELETE` | `/chores/{id}` | **admin** | Archives. |
| `POST` | `/chore-cycles` | **admin** | `{starts_on, ends_on}` → generates assignments. `409 cycle_exists` if one already starts that day. |
| `GET` | `/chore-cycles/current` | member | The cycle covering today, with all its assignments. |
| `GET` | `/chore-assignments?member_id=&status=&from=&to=` | member | |
| `POST` | `/chore-assignments/{id}/complete` | assignee or admin | Credits `completed_by_member_id` (FR-M8-10). |
| `POST` | `/chore-assignments/{id}/reassign` | assignee or admin | `{member_id}`. `409 member_inactive`. Credit follows whoever does it (FR-M8-11). |
| `GET` | `/effort-balances` | member | Every member's balance over the household window. |
| `GET` \| `POST` \| `DELETE` | `/me/absences`, `/me/absences/{id}` | member | `{starts_on, ends_on, reason?}` (FR-M8-12). |
| `POST` | `/effort-adjustments` | **admin** | `{member_id, points, reason}`. `reason` is required — an unexplained adjustment to a fairness ledger is indistinguishable from favouritism (FR-M8-14). |

`GET /effort-balances`:

```json
{
  "window_days": 60,
  "window_start": "2026-07-05",
  "members": [
    { "member_id": "...", "display_name": "Daniel",
      "effort_points": 34, "completed_count": 11, "pending_count": 2 },
    { "member_id": "...", "display_name": "Papá",
      "effort_points": 31, "completed_count": 7, "pending_count": 1 }
  ]
}
```

`completed_count` is safe to expose here — chores carry no visibility rules, so
the reasoning in §3.1 that forbids counts in a financial summary does not apply.
