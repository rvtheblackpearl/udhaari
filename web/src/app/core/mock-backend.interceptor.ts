import { HttpErrorResponse, HttpInterceptorFn, HttpRequest, HttpResponse } from '@angular/common/http';
import { Observable, delay, of, throwError } from 'rxjs';
import { environment } from '../../environments/environment';
import { Contact, Entry, EntryInput, User } from './models';
import { handleGroups } from './mock-groups';

/**
 * In-browser fake of the Udhaari API (`npm run start:mock`).
 * Mirrors API.md exactly, so the UI can be built and demoed without the Go backend.
 * Data is kept in localStorage under `udhaari_mock_db`.
 */

interface DbUser extends Omit<User, 'email_verified_at'> {
  password: string;
}
interface DbContact {
  id: number;
  user_id: number;
  name: string;
  phone: string | null;
  note: string | null;
  created_at: string;
}
interface DbEntry extends Omit<Entry, 'contact_name'> {
  user_id: number;
}
interface Db {
  seq: number;
  users: DbUser[];
  tokens: Record<string, number>;
  contacts: DbContact[];
  entries: DbEntry[];
}

const KEY = 'udhaari_mock_db';

function load(): Db {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as Db;
  } catch {}
  return { seq: 1, users: [], tokens: {}, contacts: [], entries: [] };
}
function save(db: Db): void {
  localStorage.setItem(KEY, JSON.stringify(db));
}
const now = () => new Date().toISOString();
const pub = (u: DbUser): User => ({ id: u.id, name: u.name, email: u.email, email_verified_at: '2026-01-01T00:00:00Z', upi_id: u.upi_id ?? null });

function ok<T>(body: T, status = 200): Observable<HttpResponse<T>> {
  return of(new HttpResponse({ status, body })).pipe(delay(120));
}
function fail(status: number, message: string, errors?: Record<string, string[]>): Observable<never> {
  return throwError(
    () => new HttpErrorResponse({ status, statusText: message, error: { message, errors } }),
  ).pipe(delay(120));
}

function balanceOf(db: Db, contactId: number): number {
  return db.entries
    .filter((e) => e.contact_id === contactId)
    .reduce((sum, e) => sum + (e.type === 'gave' ? e.amount_paise : -e.amount_paise), 0);
}

function toContact(db: Db, c: DbContact): Contact {
  const entries = db.entries.filter((e) => e.contact_id === c.id);
  const last = entries.map((e) => e.entry_date).sort().at(-1) ?? null;
  return {
    id: c.id,
    name: c.name,
    phone: c.phone,
    note: c.note,
    balance_paise: balanceOf(db, c.id),
    last_entry_at: last,
    created_at: c.created_at,
  };
}

function toEntry(db: Db, e: DbEntry): Entry {
  const { user_id: _u, ...rest } = e;
  return { ...rest, contact_name: db.contacts.find((c) => c.id === e.contact_id)?.name };
}

function sortEntries(a: DbEntry, b: DbEntry): number {
  return b.entry_date.localeCompare(a.entry_date) || b.id - a.id;
}

function validateEntry(body: Partial<EntryInput>, db: Db, userId: number): Record<string, string[]> {
  const errors: Record<string, string[]> = {};
  if (!db.contacts.some((c) => c.id === body.contact_id && c.user_id === userId))
    errors['contact_id'] = ['Contact not found.'];
  if (body.type !== 'gave' && body.type !== 'got') errors['type'] = ['Type must be gave or got.'];
  if (!Number.isInteger(body.amount_paise) || (body.amount_paise ?? 0) <= 0)
    errors['amount_paise'] = ['Amount must be greater than 0.'];
  if (!body.entry_date) errors['entry_date'] = ['Date is required.'];
  return errors;
}


/** Very rough stand-in for the server's LLM, only so the UI can be built and demoed in mock mode. */
function mockPreview(text: string, contacts: DbContact[]) {
  const today = new Date().toISOString().slice(0, 10);
  const rows: any[] = [];
  const ignored: string[] = [];
  const stop = new Set(['ko', 'se', 'ne', 'ke', 'liye', 'diye', 'diya', 'liya', 'gave', 'got', 'paid', 'lent', 'from', 'to', 'me', 'i', 'rs', 'received', 'wapas', 'for', 'kal', 'aaj', 'borrowed', 'back', 'yesterday', 'today', 'tea', 'snacks']);
  for (const raw of text.split(/\n+|\.\s+/).map((l) => l.trim().replace(/\.$/, '')).filter(Boolean)) {
    const amountMatch = raw.match(/(?:₹|rs\.?\s*)?(\d[\d,]*(?:\.\d+)?)\s*(k|l|lakh)?\b/i);
    const name = raw.split(/\s+/).find((w) => /^[A-Za-z]{2,}$/.test(w) && !stop.has(w.toLowerCase()));
    if (!amountMatch || !name || /^total/i.test(raw)) {
      ignored.push(raw.slice(0, 80));
      continue;
    }
    const unit = (amountMatch[2] ?? '').toLowerCase();
    const rupees = Number(amountMatch[1].replace(/,/g, '')) * (unit === 'k' ? 1000 : unit ? 100000 : 1);
    const plain = raw.replace(/\b(ke liye|for)\b.*/i, '');
    const got = /\b(se|from|received|got|borrowed|liye|liya|ne)\b|gave me|paid me|me back/i.test(plain);
    const exact = contacts.find((c) => c.name.toLowerCase() === name.toLowerCase());
    const near = contacts.filter((c) => c !== exact && c.name.toLowerCase().split(' ')[0] === name.toLowerCase());
    const note = raw.match(/(?:\bfor|ke liye)\s+(.+)$/i)?.[1] ?? raw.match(/-\s*([a-z][a-z &]+?)\s+\d/i)?.[1] ?? null;
    rows.push({
      name,
      contact_id: exact?.id ?? null,
      suggested_contact_id: near[0]?.id ?? null,
      candidates: near.slice(0, 3).map((c) => ({ id: c.id, name: c.name })),
      type: got ? 'got' : 'gave',
      amount_paise: Math.round(rupees * 100),
      entry_date: /\bkal\b|yesterday/i.test(raw) ? new Date(Date.now() - 864e5).toISOString().slice(0, 10) : today,
      due_date: null,
      note,
      confidence: /\b(se|ko|from|to|gave|got|paid|lent|received)\b/i.test(raw) ? 'high' : 'low',
      problems: /\b(se|ko|from|to|gave|got|paid|lent|received|liye|diye)\b/i.test(raw) ? [] : ["Couldn't tell if you gave or got this. Please check."],
    });
  }
  return { rows, ignored, provider: 'mock' };
}

function handle(req: HttpRequest<unknown>): Observable<HttpResponse<unknown>> {
  const db = load();
  const path = req.url.slice(environment.apiUrl.length).split('?')[0];
  const body = (req.body ?? {}) as Record<string, any>;
  const m = req.method;

  // ---- public routes ----
  if (m === 'POST' && path === '/auth/register') {
    const errors: Record<string, string[]> = {};
    if (!body['name']?.trim()) errors['name'] = ['Name is required.'];
    if (!/^\S+@\S+\.\S+$/.test(body['email'] ?? '')) errors['email'] = ['Enter a valid email.'];
    else if (db.users.some((u) => u.email === body['email'].toLowerCase()))
      errors['email'] = ['This email is already registered.'];
    if ((body['password'] ?? '').length < 8) errors['password'] = ['Password must be at least 8 characters.'];
    if (Object.keys(errors).length) return fail(422, 'Please fix the errors below.', errors);
    const user: DbUser = {
      id: db.seq++,
      name: body['name'].trim(),
      email: body['email'].toLowerCase(),
      password: body['password'],
    };
    db.users.push(user);
    const token = crypto.randomUUID();
    db.tokens[token] = user.id;
    save(db);
    return ok({ token, user: pub(user) }, 201);
  }
  // Forgot / reset password: in mock mode the emailed code is always 123456.
  if (m === 'POST' && path === '/auth/password/forgot') return ok(null, 204);
  if (m === 'POST' && path === '/auth/password/reset') {
    const user = db.users.find((u) => u.email === (body['email'] ?? '').toLowerCase());
    if (!user || String(body['code']).replace(/\D/g, '') !== '123456')
      return fail(422, 'Please fix the errors below.', { code: ['That code is wrong or has expired. Ask for a new one.'] });
    user.password = body['password'];
    for (const [t, id] of Object.entries(db.tokens)) if (id === user.id) delete db.tokens[t];
    const token = crypto.randomUUID();
    db.tokens[token] = user.id;
    save(db);
    return ok({ token, user: pub(user) });
  }
  if (m === 'POST' && path === '/auth/login') {
    const user = db.users.find((u) => u.email === (body['email'] ?? '').toLowerCase());
    if (!user || user.password !== body['password']) return fail(422, 'Incorrect email or password.');
    const token = crypto.randomUUID();
    db.tokens[token] = user.id;
    save(db);
    return ok({ token, user: pub(user) });
  }

  // ---- authenticated routes ----
  const header = req.headers.get('Authorization') ?? '';
  const token = header.replace(/^Bearer\s+/, '');
  const userId = db.tokens[token];
  const user = db.users.find((u) => u.id === userId);
  if (!user) return fail(401, 'Unauthenticated.');

  if (m === 'GET' && path === '/auth/me') return ok({ data: pub(user) });
  if (m === 'POST' && path === '/auth/logout') {
    delete db.tokens[token];
    save(db);
    return ok(null, 204);
  }

  if (m === 'PUT' && path === '/auth/me') {
    const errors: Record<string, string[]> = {};
    const email = (body['email'] ?? '').toLowerCase().trim();
    if (!body['name']?.trim()) errors['name'] = ['The name field is required.'];
    if (!/^\S+@\S+\.\S+$/.test(email)) errors['email'] = ['Enter a valid email.'];
    else if (db.users.some((u) => u.email === email && u.id !== user.id)) errors['email'] = ['This email is already registered.'];
    if (Object.keys(errors).length) return fail(422, 'Please fix the errors below.', errors);
    if (typeof body['upi_id'] === 'string') {
      const upi = body['upi_id'].trim().toLowerCase();
      if (upi && !/^[a-z0-9][a-z0-9._-]{1,40}@[a-z][a-z0-9]{1,20}$/.test(upi))
        return fail(422, 'Please fix the errors below.', { upi_id: ['Enter a UPI ID like name@okhdfcbank.'] });
      user.upi_id = upi || null;
    }
    user.name = body['name'].trim();
    user.email = email;
    save(db);
    return ok({ data: pub(user) });
  }
  if (m === 'PUT' && path === '/auth/password') {
    if (body['current_password'] !== user.password)
      return fail(422, 'Please fix the errors below.', { current_password: ['Your current password is incorrect.'] });
    if ((body['password'] ?? '').length < 8)
      return fail(422, 'Please fix the errors below.', { password: ['The new password field must be at least 8 characters.'] });
    user.password = body['password'];
    for (const [t, id] of Object.entries(db.tokens)) if (id === user.id && t !== token) delete db.tokens[t];
    save(db);
    return ok(null, 204);
  }
  if (m === 'DELETE' && path === '/auth/tokens') {
    for (const [t, id] of Object.entries(db.tokens)) if (id === user.id) delete db.tokens[t];
    save(db);
    return ok(null, 204);
  }

  const mine = db.contacts.filter((c) => c.user_id === user.id);

  if (m === 'GET' && path === '/dashboard') {
    const balances = mine.map((c) => balanceOf(db, c.id));
    const toGet = balances.filter((b) => b > 0).reduce((a, b) => a + b, 0);
    const toGive = -balances.filter((b) => b < 0).reduce((a, b) => a + b, 0);
    const recent = db.entries
      .filter((e) => e.user_id === user.id)
      .sort(sortEntries)
      .slice(0, 10)
      .map((e) => toEntry(db, e));
    return ok({
      data: { to_get_paise: toGet, to_give_paise: toGive, net_paise: toGet - toGive, contacts_count: mine.length, recent },
    });
  }

  if (path === '/contacts') {
    if (m === 'GET') {
      const q = (req.params.get('search') ?? '').toLowerCase();
      const list = mine
        .filter((c) => !q || c.name.toLowerCase().includes(q) || (c.phone ?? '').includes(q))
        .map((c) => toContact(db, c))
        .sort((a, b) => (b.last_entry_at ?? b.created_at).localeCompare(a.last_entry_at ?? a.created_at));
      return ok({ data: list });
    }
    if (m === 'POST') {
      if (!body['name']?.trim()) return fail(422, 'Please fix the errors below.', { name: ['Name is required.'] });
      const c: DbContact = {
        id: db.seq++,
        user_id: user.id,
        name: body['name'].trim(),
        phone: body['phone'] || null,
        note: body['note'] || null,
        created_at: now(),
      };
      db.contacts.push(c);
      save(db);
      return ok({ data: toContact(db, c) }, 201);
    }
  }

  let match = path.match(/^\/contacts\/(\d+)(\/entries)?$/);
  if (match) {
    const c = mine.find((x) => x.id === Number(match![1]));
    if (!c) return fail(404, 'Contact not found.');
    if (match[2] && m === 'GET') {
      return ok({ data: db.entries.filter((e) => e.contact_id === c.id).sort(sortEntries).map((e) => toEntry(db, e)) });
    }
    if (m === 'GET') return ok({ data: toContact(db, c) });
    if (m === 'PUT') {
      if (!body['name']?.trim()) return fail(422, 'Please fix the errors below.', { name: ['Name is required.'] });
      Object.assign(c, { name: body['name'].trim(), phone: body['phone'] || null, note: body['note'] || null });
      save(db);
      return ok({ data: toContact(db, c) });
    }
    if (m === 'DELETE') {
      db.contacts = db.contacts.filter((x) => x.id !== c.id);
      db.entries = db.entries.filter((e) => e.contact_id !== c.id);
      save(db);
      return ok(null, 204);
    }
  }

  if (m === 'POST' && path === '/entries') {
    const errors = validateEntry(body as EntryInput, db, user.id);
    if (Object.keys(errors).length) return fail(422, 'Please fix the errors below.', errors);
    const e: DbEntry = {
      id: db.seq++,
      user_id: user.id,
      contact_id: body['contact_id'],
      type: body['type'],
      amount_paise: body['amount_paise'],
      entry_date: body['entry_date'],
      due_date: body['due_date'] || null,
      note: body['note'] || null,
      created_at: now(),
    };
    db.entries.push(e);
    save(db);
    return ok({ data: toEntry(db, e) }, 201);
  }

  if (path.startsWith('/groups')) {
    return handleGroups(m, path, body, user, db.users) ?? fail(404, 'Not found.');
  }

  if (m === 'POST' && path === '/ask') {
    const list = db.contacts
      .filter((c) => c.user_id === user.id)
      .map((c) => ({ c, b: balanceOf(db, c.id) }))
      .filter((x) => x.b > 0)
      .sort((a, b) => b.b - a.b);
    const people = list.slice(0, 5).map(({ c, b }) => ({ id: c.id, name: c.name, balance_paise: b, detail: `${c.name} owes you ₹${(b / 100).toLocaleString('en-IN')}.` }));
    const answer = people.length ? `${people[0].name} owes you the most (mock answer).` : 'Nobody owes you anything right now (mock answer).';
    return ok({ data: { answer, intent: 'top_owed', entries: [], people, unmatched: [], provider: 'mock' } });
  }
  if (m === 'POST' && path === '/imports/preview') {
    const text = String(body['text'] ?? '');
    if (!text.trim()) return fail(422, 'Please fix the errors below.', { text: ['The text field is required.'] });
    if (text.length > 5000) return fail(422, 'Please fix the errors below.', { text: ['The text field must not be greater than 5000 characters.'] });
    return ok({ data: mockPreview(text, mine) }).pipe(delay(900));
  }
  if (m === 'POST' && path === '/transcriptions') {
    if (!(body instanceof FormData) || !body.get('audio')) return fail(422, 'Please fix the errors below.', { audio: ['The audio field is required.'] });
    return ok({ data: { text: 'Gave Rahul 1500 for petrol. Borrowed 2k from Amit yesterday.', provider: 'mock' } }).pipe(delay(1200));
  }
  if (m === 'POST' && path === '/imports') {
    const rows = (body['rows'] ?? []) as any[];
    let contactsCreated = 0;
    for (const row of rows) {
      let contactId = row.contact_id as number | null;
      if (!contactId) {
        const name = String(row.new_contact_name ?? '').trim();
        let c = db.contacts.find((x) => x.user_id === user.id && x.name.toLowerCase() === name.toLowerCase());
        if (!c) {
          c = { id: db.seq++, user_id: user.id, name, phone: null, note: null, created_at: now() };
          db.contacts.push(c);
          contactsCreated++;
        }
        contactId = c.id;
      }
      db.entries.push({
        id: db.seq++, user_id: user.id, contact_id: contactId, type: row.type, amount_paise: row.amount_paise,
        entry_date: row.entry_date, due_date: row.due_date ?? null, note: row.note ?? null, created_at: now(),
      });
    }
    save(db);
    return ok({ data: { entries_created: rows.length, contacts_created: contactsCreated } }, 201);
  }

  match = path.match(/^\/entries\/(\d+)$/);
  if (match) {
    const e = db.entries.find((x) => x.id === Number(match![1]) && x.user_id === user.id);
    if (!e) return fail(404, 'Entry not found.');
    if (m === 'PUT') {
      const errors = validateEntry(body as EntryInput, db, user.id);
      if (Object.keys(errors).length) return fail(422, 'Please fix the errors below.', errors);
      Object.assign(e, {
        contact_id: body['contact_id'],
        type: body['type'],
        amount_paise: body['amount_paise'],
        entry_date: body['entry_date'],
        due_date: body['due_date'] || null,
        note: body['note'] || null,
      });
      save(db);
      return ok({ data: toEntry(db, e) });
    }
    if (m === 'DELETE') {
      db.entries = db.entries.filter((x) => x.id !== e.id);
      save(db);
      return ok(null, 204);
    }
  }

  return fail(404, 'Not found.');
}

export const mockBackendInterceptor: HttpInterceptorFn = (req, next) => {
  if (!environment.useMock || !req.url.startsWith(environment.apiUrl)) return next(req);
  return handle(req);
};
