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
| POST | `/auth/register` | `{name, email, password}` | `201 {token, user}` |
| POST | `/auth/login` | `{email, password}` | `200 {token, user}` / `422` wrong credentials |
| POST | `/auth/logout` | – | `204` (revokes current token) |
| GET | `/auth/me` | – | `200 {data: user}` |
| PUT | `/auth/me` | `{name, email}` | `200 {data: user}` (email unique, lower-cased) |
| PUT | `/auth/password` | `{current_password, password}` | `204`, signs out every other device |
| DELETE | `/auth/tokens` | – | `204`, signs out every device |

`user = {id, name, email}`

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

| POST | `/transcriptions` | multipart `audio` (webm/mp4/ogg/wav, max 25 MB) | `200 {data: {text, provider}}`; `503` if no STT provider, `502` if it failed |

Voice notes are forwarded to the speech-to-text provider (`STT_PROVIDER`, `STT_FALLBACK` in `api/.env`; see `api/support/stt/stt.go`) and never stored. Rate-limited to 10 per minute per user.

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
