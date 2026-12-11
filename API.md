# Udhaari API contract (v1)

Base URL: `/api/v1` (browser always calls same origin; nginx / Angular dev proxy forwards to the API).
All requests and responses are JSON. Money is **always integer paise** (₹1 = 100). Dates are `YYYY-MM-DD`.

## Auth

Bearer token in the `Authorization` header: `Authorization: Bearer <token>`.

* Token = 40 random bytes, hex/base64url encoded, returned **once** at login/register.
* Only `sha256(token)` is stored in `api_tokens.token_hash`.
* Missing/invalid/expired token → `401 {"message":"Unauthenticated."}`.

| Method | Path | Body | Response |
|---|---|---|---|
| POST | `/auth/register` | `{name, email, password, device_name?}` | `201 {token, user}` |
| POST | `/auth/login` | `{email, password, device_name?}` | `200 {token, user}` / `422` wrong credentials |
| POST | `/auth/logout` | – | `204` (revokes current token) |
| GET | `/auth/me` | – | `200 {data: user}` |
| PUT | `/auth/me` | `{name, email, current_password?}` | `200 {data: user}` (email unique, lower-cased; `current_password` required when the email changes) |
| PUT | `/auth/password` | `{current_password, password}` | `204`, signs out every other device |
| DELETE | `/auth/tokens` | – | `204`, signs out every device |

| POST | `/auth/email/code` | – | `204`, emails a new 6-digit code (1/min, 6/hour) |
| POST | `/auth/email/verify` | `{code}` | `200 {data: user}` / `422` wrong or expired code |
| POST | `/auth/password/forgot` | `{email}` | always `204` (never reveals whether the email has an account) |
| POST | `/auth/password/reset` | `{email, code, password, device_name?}` | `200 {token, user}`, signs out every other device |

`user = {id, name, email, email_verified_at|null}`

**Email confirmation.** New accounts (and accounts whose email changes) get a 6-digit code by email, valid 15 minutes,
5 wrong tries per code. Until `email_verified_at` is set, every route except the `/auth/*` ones above answers
`403 {"message": "Your email address is not verified."}`. A password reset also counts as confirming the email.

Validation: name required (max 100), email valid + unique (lower-cased), password min 8.
Login is rate-limited (e.g. 5/min per IP+email).

## Contacts (people)

`contact = {id, name, phone|null, note|null, balance_paise, last_entry_at|null, created_at}`

`balance_paise = SUM(gave) - SUM(got)` for that contact → **> 0 you will get, < 0 you will give, 0 settled.**

| Method | Path | Body | Response |
|---|---|---|---|
| GET | `/contacts?search=` | – | `200 {data: contact[]}` sorted by latest activity |
| POST | `/contacts` | `{name, phone?, note?}` | `201 {data: contact}` |
| GET | `/contacts/{id}` | – | `200 {data: contact}` |
| PUT | `/contacts/{id}` | `{name, phone?, note?}` | `200 {data: contact}` |
| DELETE | `/contacts/{id}` | – | `204` (deletes the contact and all its entries) |
| GET | `/contacts/{id}/entries` | – | `200 {data: entry[]}` newest first |

## Entries

`entry = {id, contact_id, contact_name?, type: "gave"|"got", amount_paise, entry_date, due_date|null, note|null, created_at}`

| Method | Path | Body | Response |
|---|---|---|---|
| POST | `/entries` | `{contact_id, type, amount_paise, entry_date, due_date?, note?}` | `201 {data: entry}` |
| PUT | `/entries/{id}` | same as POST | `200 {data: entry}` |
| DELETE | `/entries/{id}` | – | `204` |

Validation: contact must belong to the user, type in (gave, got), amount_paise integer 1..10,000,000,000, entry_date required valid date, note max 255.

## Dashboard

`GET /dashboard` →

```json
{ "data": {
  "to_get_paise": 99950,
  "to_give_paise": 200000,
  "net_paise": -100050,
  "contacts_count": 2,
  "recent": [ entry (with contact_name), ... max 10 ]
}}
```

`to_get_paise` = sum of positive contact balances, `to_give_paise` = absolute sum of negative ones.

## Smart import

| Method | Path | Body | Response |
|---|---|---|---|
| POST | `/imports/preview` | `{text}` (max 5,000 chars) | `200 {data: {rows, ignored, provider}}`. Saves nothing. `503` if no LLM is set up, `502` if the provider failed |
| POST | `/imports` | `{rows: [{contact_id \| new_contact_name, type, amount_paise, entry_date, due_date?, note?}]}` (max 100) | `201 {data: {entries_created, contacts_created}}`, all in one transaction |

Preview row: `{name, contact_id (exact match) | null, suggested_contact_id | null, candidates: [{id, name}], type, amount_paise, entry_date, due_date, note, confidence: high|medium|low, problems: [string]}`.
The LLM is picked in `api/.env` (`LLM_PROVIDER`, `LLM_FALLBACK`, `<PROVIDER>_API_KEY`); see `api/support/llm/llm.go`.
Preview is rate-limited to 10 per minute per user.

| POST | `/ask` | `{question}` (max 300 chars) | `200 {data: {answer, intent, entries, people, unmatched, provider}}`; `503` if no LLM, `502` if it failed |

**Ask your ledger.** Only the question goes to the LLM, which returns a small spec
(`intent`: total, count, list, balance, top_owed, top_owing, oldest_pending, overdue or unsupported; plus people, type, dates, note word).
The API resolves names against the user's own people and computes every number itself (`api/actions/ask.go`), so the AI never sees
the ledger and can't invent amounts. Counts toward the daily AI limit like Smart import.

| POST | `/transcriptions` | multipart `audio` (webm/mp4/ogg/wav, max 25 MB) | `200 {data: {text, provider}}`; `503` if no STT provider, `502` if it failed |

Voice notes are forwarded to the speech-to-text provider (`STT_PROVIDER`, `STT_FALLBACK` in `api/.env`; see `api/support/stt/stt.go`) and never stored. Rate-limited to 10 per minute per user.

## Groups (shared expenses)

Everything here needs a confirmed email. People who aren't in a group get **404** for it, so groups stay private.
Members are known by email: invited people can be split with straight away and join automatically once they sign up and confirm that email.
Money is in paise everywhere.

| Method | Path | What it does |
| --- | --- | --- |
| GET | `/groups` | Your groups: `id, name, emoji, members_count, my_net_paise, simplify_debts` |
| POST | `/groups` | `{name, emoji?, members: [{email, name?}]}` → group detail (201). Invites are emailed. |
| GET | `/groups/{id}` | Detail: members (`joined`, `is_me`, `net_paise`, `upi_id`), `debts`, `total_spent_paise`, `my_share_paise`, `my_net_paise` |
| PUT | `/groups/{id}` | `{name, emoji?, simplify_debts}` |
| DELETE | `/groups/{id}` | Owner only (403 otherwise). Deletes everything in it. |
| POST | `/groups/{id}/members` | `{email, name?}`: adds and emails them (max 50 people) |
| DELETE | `/groups/{id}/members/{member}` | Remove someone (owner), or leave (yourself). 422 if their balance isn't zero or they're in any expense. |
| GET | `/groups/{id}/expenses` | `{expenses: [...with splits], settlements: [...]}` |
| POST / PUT | `/groups/{id}/expenses[/{expense}]` | See below |
| DELETE | `/groups/{id}/expenses/{expense}` | Soft delete (can be undone) |
| POST | `/groups/{id}/expenses/{expense}/restore` | Undo a delete |
| POST | `/groups/{id}/settlements` | `{from_member_id, to_member_id, amount_paise, settled_on, note?}`: "settle up" |
| DELETE | `/groups/{id}/settlements/{settlement}` | Remove a recorded payment |
| GET | `/groups/{id}/activity` | Last 100 events; `can_undo` marks a deleted expense that can be restored |

Expense body:

```json
{
  "description": "Dinner", "amount_paise": 90000, "expense_date": "2026-12-11", "note": null,
  "split_type": "equal",
  "payers": [{ "member_id": 1, "paid_paise": 90000 }],
  "splits": [{ "member_id": 1, "value": 1 }, { "member_id": 2, "value": 1 }]
}
```

- `payers` must add up to `amount_paise` (one or more people can pay).
- `splits[].value` means: **equal** 1 = include, 0 = leave out · **exact** paise, must add up to the amount · **percent** basis points (12.5% = 1250), must add up to 10000 · **shares** whole units (2 for a couple).
- Leftover paise go one by one to the first people listed, so shares always add up exactly. Problems come back as 422 on `splits`.

Balances: `net = paid − owed`, plus payments made, minus payments received. With `simplify_debts` on (the default), `debts` is the fewest payments that settle everyone; off, it's what each pair owes each other.

Profile: `PUT /auth/me` also takes `upi_id` (`name@bank`, optional; `""` removes it). Members' UPI IDs appear in the group detail so the apps can show a "Pay with UPI" button (`upi://pay?pa=…&am=…`).

## Errors

* `401` unauthenticated, `404` not found (also for another user's data: never leak existence), `429` rate limited.
* `422` validation:

```json
{ "message": "Please fix the errors below.", "errors": { "email": ["This email is already registered."] } }
```

## Database (PostgreSQL)

```
users        id bigserial PK, name varchar(100), email citext/varchar unique, password varchar, created_at, updated_at
api_tokens   id bigserial PK, user_id FK→users ON DELETE CASCADE, token_hash char(64) unique, name varchar(50),
             last_used_at timestamptz null, expires_at timestamptz null (90 days), created_at, updated_at
contacts     id bigserial PK, user_id FK→users ON DELETE CASCADE, name varchar(100), phone varchar(20) null,
             note varchar(255) null, created_at, updated_at
             INDEX (user_id, name)
entries      id bigserial PK, user_id FK→users ON DELETE CASCADE, contact_id FK→contacts ON DELETE CASCADE,
             type varchar(4) CHECK (type IN ('gave','got')), amount_paise bigint CHECK (amount_paise > 0),
             entry_date date, due_date date null, note varchar(255) null, created_at, updated_at
             INDEX (contact_id, entry_date DESC), INDEX (user_id, entry_date DESC)
```

Every query is scoped by `user_id` from the authenticated token.

The Angular app ships a mock of this whole contract (`web/src/app/core/mock-backend.interceptor.ts`, `make web-mock`): treat it as the executable reference.

## Limits and validation (security)

* **Sign-up:** 5 per hour / 20 per day per IP.
* **Login:** 5 wrong tries/min per email+IP, 10 per 15 min per email (any IP), 30/min per IP.
* **Current password** (change password, change email): 5 wrong tries per hour per user.
* **Smart import / voice / Ask:** 10 per minute and `AI_DAILY_PER_USER` (default 50) per day per user each,
  plus `AI_DAILY_TOTAL` (default 2000) per day across all users. Set these in the API environment.
* **Account size:** up to 2,000 people and 50,000 entries.
* **Tokens:** expired tokens are deleted at each login; an account keeps at most 20 signed-in devices (oldest signed out).
* **Email:** sign-up and profile need a real-looking address (`name@domain.tld`); common typos such as `gmail.con` get a suggestion.
* **Text:** names can't be blank; names and notes can't contain control or invisible formatting characters; everything is trimmed.
* **Phone:** optional leading `+`, digits, spaces, `-` and `()`; 7–15 digits.
* **Dates:** `entry_date` from 2000-01-01 to tomorrow; `due_date` on or after `entry_date`, at most 10 years ahead.

Limit errors come back as `422` with a message on the relevant field.
