import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { Observable, delay, of, throwError } from 'rxjs';
import { Debt, GroupActivity, GroupDetail, GroupExpense, GroupSettlement, GroupSplit, SplitType, User } from './models';
import { formatPaise } from './money';
import { computeOwed, simplifyDebts } from './splits';

/** Mock of the /groups API for `npm run start:mock`. Kept in localStorage under `udhaari_mock_groups`. */

interface MGroup { id: number; name: string; emoji: string | null; simplify_debts: boolean; created_at: string }
interface MMember { id: number; group_id: number; user_id: number | null; email: string; name: string; role: 'owner' | 'member' }
interface MExpense extends Omit<GroupExpense, 'splits'> { group_id: number; deleted: boolean; splits: GroupSplit[] }
interface MSettlement extends GroupSettlement { group_id: number; deleted: boolean }
interface MActivity extends Omit<GroupActivity, 'can_undo'> { group_id: number }
interface GDb { seq: number; groups: MGroup[]; members: MMember[]; expenses: MExpense[]; settlements: MSettlement[]; activity: MActivity[] }

type MockUser = Omit<User, 'email_verified_at'>;

const KEY = 'udhaari_mock_groups';
const load = (): GDb => {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as GDb;
  } catch {}
  return { seq: 1, groups: [], members: [], expenses: [], settlements: [], activity: [] };
};
const save = (db: GDb) => localStorage.setItem(KEY, JSON.stringify(db));
const now = () => new Date().toISOString();
const ok = <T>(body: T, status = 200): Observable<HttpResponse<T>> => of(new HttpResponse({ status, body })).pipe(delay(120));
const invalid = (field: string, msg: string): Observable<never> =>
  throwError(() => new HttpErrorResponse({ status: 422, error: { message: msg, errors: { [field]: [msg] } } })).pipe(delay(120));
const status = (code: number, msg: string): Observable<never> =>
  throwError(() => new HttpErrorResponse({ status: code, error: { message: msg } })).pipe(delay(120));

function balances(db: GDb, g: MGroup) {
  const net = new Map<number, number>();
  const owedBy = new Map<number, number>();
  const members = db.members.filter((m) => m.group_id === g.id);
  for (const m of members) net.set(m.id, 0);
  const expenses = db.expenses.filter((e) => e.group_id === g.id && !e.deleted);
  const settlements = db.settlements.filter((s) => s.group_id === g.id && !s.deleted);
  for (const e of expenses)
    for (const s of e.splits) {
      net.set(s.member_id, (net.get(s.member_id) ?? 0) + s.paid_paise - s.owed_paise);
      owedBy.set(s.member_id, (owedBy.get(s.member_id) ?? 0) + s.owed_paise);
    }
  for (const s of settlements) {
    net.set(s.from_member_id, (net.get(s.from_member_id) ?? 0) + s.amount_paise);
    net.set(s.to_member_id, (net.get(s.to_member_id) ?? 0) - s.amount_paise);
  }
  let debts: Debt[];
  if (g.simplify_debts) {
    debts = simplifyDebts(net).map((d) => ({ from_member_id: d.from, to_member_id: d.to, amount_paise: d.amount }));
  } else {
    const owes = new Map<string, number>();
    const add = (a: number, b: number, n: number) => owes.set(`${a}:${b}`, (owes.get(`${a}:${b}`) ?? 0) + n);
    for (const e of expenses) {
      const payers = e.splits.filter((s) => s.paid_paise > 0);
      for (const d of e.splits) {
        if (!d.owed_paise) continue;
        let given = 0;
        payers.forEach((p, i) => {
          const share = i === payers.length - 1 ? d.owed_paise - given : Math.floor((d.owed_paise * p.paid_paise) / e.amount_paise);
          given += share;
          if (p.member_id !== d.member_id) add(d.member_id, p.member_id, share);
        });
      }
    }
    for (const s of settlements) add(s.from_member_id, s.to_member_id, -s.amount_paise);
    debts = [];
    const seen = new Set<string>();
    for (const key of owes.keys()) {
      const [a, b] = key.split(':').map(Number);
      const pair = `${Math.min(a, b)}:${Math.max(a, b)}`;
      if (seen.has(pair)) continue;
      seen.add(pair);
      const n = (owes.get(`${a}:${b}`) ?? 0) - (owes.get(`${b}:${a}`) ?? 0);
      if (n > 0) debts.push({ from_member_id: a, to_member_id: b, amount_paise: n });
      if (n < 0) debts.push({ from_member_id: b, to_member_id: a, amount_paise: -n });
    }
    debts.sort((x, y) => y.amount_paise - x.amount_paise);
  }
  const total = expenses.reduce((s, e) => s + e.amount_paise, 0);
  return { net, owedBy, debts, total };
}

function detail(db: GDb, g: MGroup, me: MMember, users: (MockUser & { upi_id?: string | null })[]): GroupDetail {
  const b = balances(db, g);
  return {
    id: g.id, name: g.name, emoji: g.emoji, simplify_debts: g.simplify_debts,
    my_member_id: me.id, my_role: me.role,
    members: db.members.filter((m) => m.group_id === g.id).map((m) => ({
      id: m.id, name: m.name, email: m.email, role: m.role, joined: m.user_id !== null, is_me: m.id === me.id,
      net_paise: b.net.get(m.id) ?? 0, upi_id: users.find((u) => u.id === m.user_id)?.upi_id ?? null,
    })),
    debts: b.debts, total_spent_paise: b.total, my_share_paise: b.owedBy.get(me.id) ?? 0, my_net_paise: b.net.get(me.id) ?? 0,
  };
}

export function handleGroups(
  m: string, path: string, body: Record<string, any>, user: MockUser & { upi_id?: string | null }, users: (MockUser & { upi_id?: string | null })[],
): Observable<HttpResponse<unknown>> | null {
  const db = load();
  // Claim invites sent to this email.
  for (const mem of db.members) if (mem.user_id === null && mem.email === user.email) mem.user_id = user.id;
  const log = (g: number, kind: string, summary: string, subject: number | null = null) =>
    db.activity.push({ id: db.seq++, group_id: g, kind, subject_id: subject, summary, created_at: now() });
  const invite = (g: number, email: string, name: string) => {
    const u = users.find((x) => x.email === email);
    const mem: MMember = { id: db.seq++, group_id: g, user_id: u?.id ?? null, email, name: name || u?.name || email.split('@')[0], role: 'member' };
    db.members.push(mem);
    return mem;
  };

  if (path === '/groups' && m === 'GET') {
    save(db);
    const mine = db.members.filter((x) => x.user_id === user.id);
    return ok({
      data: mine.map((me) => {
        const g = db.groups.find((x) => x.id === me.group_id)!;
        return { id: g.id, name: g.name, emoji: g.emoji, simplify_debts: g.simplify_debts,
          members_count: db.members.filter((x) => x.group_id === g.id).length, my_net_paise: balances(db, g).net.get(me.id) ?? 0 };
      }),
    });
  }
  if (path === '/groups' && m === 'POST') {
    if (!String(body['name'] ?? '').trim()) return invalid('name', 'The name field is required.');
    const g: MGroup = { id: db.seq++, name: body['name'].trim(), emoji: body['emoji'] || null, simplify_debts: true, created_at: now() };
    db.groups.push(g);
    const me: MMember = { id: db.seq++, group_id: g.id, user_id: user.id, email: user.email, name: user.name, role: 'owner' };
    db.members.push(me);
    for (const p of body['members'] ?? []) if (p.email !== user.email) invite(g.id, String(p.email).toLowerCase(), p.name ?? '');
    log(g.id, 'group_created', `${user.name} created the group`);
    save(db);
    return ok({ data: detail(db, g, me, users) }, 201);
  }

  const match = path.match(/^\/groups\/(\d+)(?:\/(members|expenses|settlements|activity)(?:\/(\d+)(\/restore)?)?)?$/);
  if (!match) return null;
  const g = db.groups.find((x) => x.id === +match[1]);
  const me = db.members.find((x) => x.group_id === g?.id && x.user_id === user.id);
  if (!g || !me) return status(404, 'Not Found');
  const sub = match[2];
  const subId = match[3] ? +match[3] : 0;
  const done = <T>(body: T, code = 200) => { save(db); return ok(body, code); };

  if (!sub) {
    if (m === 'GET') return done({ data: detail(db, g, me, users) });
    if (m === 'PUT') {
      g.name = String(body['name'] ?? g.name).trim() || g.name;
      g.emoji = body['emoji'] || null;
      g.simplify_debts = !!body['simplify_debts'];
      log(g.id, 'group_updated', `${me.name} updated the group settings`);
      return done({ data: detail(db, g, me, users) });
    }
    if (m === 'DELETE') {
      if (me.role !== 'owner') return status(403, 'Only the person who created the group can delete it.');
      db.groups = db.groups.filter((x) => x.id !== g.id);
      db.members = db.members.filter((x) => x.group_id !== g.id);
      return done(null, 204);
    }
  }
  if (sub === 'members') {
    if (m === 'POST') {
      const email = String(body['email'] ?? '').trim().toLowerCase();
      if (!/^\S+@\S+\.\S+$/.test(email)) return invalid('email', 'Enter a valid email.');
      if (db.members.some((x) => x.group_id === g.id && x.email === email)) return invalid('email', 'This person is already in the group.');
      const mem = invite(g.id, email, body['name'] ?? '');
      log(g.id, 'member_added', `${me.name} added ${mem.name}`, mem.id);
      return done({ data: detail(db, g, me, users) }, 201);
    }
    if (m === 'DELETE') {
      const mem = db.members.find((x) => x.group_id === g.id && x.id === subId);
      if (!mem) return status(404, 'Not Found');
      if (mem.role === 'owner') return invalid('member', "The group's creator can't leave. Delete the group instead.");
      const n = balances(db, g).net.get(mem.id) ?? 0;
      if (n !== 0) return invalid('member', `${mem.name} still has a balance of ${formatPaise(n)} in this group. Settle up first.`);
      if (db.expenses.some((e) => e.group_id === g.id && e.splits.some((s) => s.member_id === mem.id)))
        return invalid('member', `${mem.name} is part of expenses in this group, so they can't be removed.`);
      db.members = db.members.filter((x) => x.id !== mem.id);
      log(g.id, 'member_removed', mem.id === me.id ? `${me.name} left the group` : `${me.name} removed ${mem.name}`);
      return done(null, 204);
    }
  }
  if (sub === 'expenses') {
    if (m === 'GET' && !subId) {
      return done({ data: {
        expenses: db.expenses.filter((e) => e.group_id === g.id && !e.deleted).sort((a, b) => b.expense_date.localeCompare(a.expense_date) || b.id - a.id),
        settlements: db.settlements.filter((s) => s.group_id === g.id && !s.deleted),
      } });
    }
    if (match[4] && m === 'POST') {
      const e = db.expenses.find((x) => x.group_id === g.id && x.id === subId && x.deleted);
      if (!e) return status(404, 'Expense not found.');
      e.deleted = false;
      log(g.id, 'expense_restored', `${me.name} restored “${e.description}” (${formatPaise(e.amount_paise)})`, e.id);
      return done({ data: e });
    }
    if (m === 'DELETE') {
      const e = db.expenses.find((x) => x.group_id === g.id && x.id === subId && !x.deleted);
      if (!e) return status(404, 'Expense not found.');
      e.deleted = true;
      log(g.id, 'expense_deleted', `${me.name} deleted “${e.description}” (${formatPaise(e.amount_paise)})`, e.id);
      return done(null, 204);
    }
    if (m === 'POST' || m === 'PUT') {
      const amount = +body['amount_paise'];
      if (!String(body['description'] ?? '').trim()) return invalid('description', 'The description field is required.');
      if (!Number.isInteger(amount) || amount <= 0) return invalid('amount_paise', 'Enter the amount.');
      const ids = new Set(db.members.filter((x) => x.group_id === g.id).map((x) => x.id));
      const payers: { member_id: number; paid_paise: number }[] = body['payers'] ?? [];
      const parts: { member_id: number; value: number }[] = body['splits'] ?? [];
      if ([...payers, ...parts].some((p) => !ids.has(p.member_id))) return invalid('splits', "Someone in the split isn't in this group.");
      const paidTotal = payers.reduce((s, p) => s + p.paid_paise, 0);
      if (paidTotal !== amount) return invalid('splits', `What people paid adds up to ${formatPaise(paidTotal)}, but the expense is ${formatPaise(amount)}.`);
      const { owed, error } = computeOwed(body['split_type'] as SplitType, amount, parts);
      if (error) return invalid('splits', error);
      const splits: GroupSplit[] = [];
      for (const id of ids) {
        const paid = payers.filter((p) => p.member_id === id).reduce((s, p) => s + p.paid_paise, 0);
        const value = parts.find((p) => p.member_id === id)?.value ?? 0;
        if (paid || owed.get(id) || value) splits.push({ member_id: id, paid_paise: paid, owed_paise: owed.get(id) ?? 0, share_value: value });
      }
      const fields = {
        description: body['description'].trim(), amount_paise: amount, expense_date: body['expense_date'],
        note: body['note'] || null, split_type: body['split_type'], splits,
      };
      let e: MExpense;
      if (m === 'PUT') {
        const found = db.expenses.find((x) => x.group_id === g.id && x.id === subId && !x.deleted);
        if (!found) return status(404, 'Expense not found.');
        e = Object.assign(found, fields);
        log(g.id, 'expense_edited', `${me.name} edited “${e.description}” (${formatPaise(e.amount_paise)})`, e.id);
      } else {
        e = { id: db.seq++, group_id: g.id, deleted: false, created_at: now(), ...fields };
        db.expenses.push(e);
        log(g.id, 'expense_added', `${me.name} added “${e.description}” (${formatPaise(e.amount_paise)})`, e.id);
      }
      return done({ data: e }, m === 'POST' ? 201 : 200);
    }
  }
  if (sub === 'settlements') {
    if (m === 'POST') {
      const from = db.members.find((x) => x.group_id === g.id && x.id === body['from_member_id']);
      const to = db.members.find((x) => x.group_id === g.id && x.id === body['to_member_id']);
      if (!from || !to) return invalid('from_member_id', 'Both people must be in this group.');
      if (from.id === to.id) return invalid('to_member_id', 'Pick two different people.');
      const s: MSettlement = { id: db.seq++, group_id: g.id, deleted: false, from_member_id: from.id, to_member_id: to.id,
        amount_paise: body['amount_paise'], settled_on: body['settled_on'], note: body['note'] || null, created_at: now() };
      db.settlements.push(s);
      log(g.id, 'settlement_added', `${me.name} recorded: ${from.name} paid ${to.name} ${formatPaise(s.amount_paise)}`, s.id);
      return done({ data: s }, 201);
    }
    if (m === 'DELETE') {
      const s = db.settlements.find((x) => x.group_id === g.id && x.id === subId && !x.deleted);
      if (!s) return status(404, 'Not Found');
      s.deleted = true;
      log(g.id, 'settlement_deleted', `${me.name} deleted a payment of ${formatPaise(s.amount_paise)}`, s.id);
      return done(null, 204);
    }
  }
  if (sub === 'activity' && m === 'GET') {
    const undone = new Set<number>();
    const items = db.activity.filter((a) => a.group_id === g.id).sort((a, b) => b.id - a.id).map((a) => {
      const deleted = a.kind === 'expense_deleted' && a.subject_id !== null && db.expenses.some((e) => e.id === a.subject_id && e.deleted);
      const can_undo = deleted && !undone.has(a.subject_id!);
      if (can_undo) undone.add(a.subject_id!);
      return { ...a, can_undo };
    });
    return done({ data: items });
  }
  return null;
}
