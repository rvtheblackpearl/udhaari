import { Component, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ApiService, parseError } from '../../core/api.service';
import { emailProblem, normalizeEmail } from '../../core/email';
import { Debt, GroupActivity, GroupDetail, GroupExpense, GroupMember, GroupSettlement } from '../../core/models';
import { formatPaise, rupeesToPaise, todayISO, upiLink } from '../../core/money';
import { ExpenseForm } from '../../shared/expense-form';
import { Icon } from '../../shared/icon';
import { MoneyPipe, NiceDatePipe } from '../../shared/money.pipe';
import { Sheet } from '../../shared/sheet';

type Tab = 'balances' | 'expenses' | 'activity' | 'people';

type FeedItem =
  | { kind: 'expense'; date: string; id: number; expense: GroupExpense }
  | { kind: 'settlement'; date: string; id: number; settlement: GroupSettlement };

@Component({
  selector: 'app-group-page',
  imports: [RouterLink, MoneyPipe, NiceDatePipe, Icon, Sheet, ExpenseForm],
  template: `
    <div class="mb-4 flex items-center gap-2">
      <a routerLink="/groups" class="grid h-11 w-11 place-items-center rounded-full text-muted hover:bg-surface-2" aria-label="Back to groups">
        <app-icon name="back" [size]="22" />
      </a>
      @if (group(); as g) {
        <span class="text-2xl">{{ g.emoji || '👥' }}</span>
        <h1 class="min-w-0 flex-1 truncate font-display text-2xl font-bold tracking-tight">{{ g.name }}</h1>
        <button class="grid h-11 w-11 place-items-center rounded-full text-muted hover:bg-surface-2" aria-label="Group settings" (click)="openSettings()">
          <app-icon name="settings" [size]="20" />
        </button>
      }
    </div>

    @if (error()) {
      <p class="card p-4 text-sm text-give">{{ error() }}</p>
    } @else if (!group()) {
      <div class="card h-28 animate-pulse bg-surface-2"></div>
    } @else {
      @let g = group()!;
      <section class="mb-4 rounded-card bg-hero p-5 text-on-hero" aria-label="Your balance">
        @if (g.my_net_paise === 0) {
          <p class="text-xs font-medium tracking-wide text-hero-muted uppercase">Your balance</p>
          <p class="mt-1 font-display text-[28px] leading-tight font-bold">All settled up ✓</p>
        } @else {
          <p class="text-xs font-medium tracking-wide text-hero-muted uppercase">{{ g.my_net_paise > 0 ? 'You get back' : 'You owe' }}</p>
          <p class="num mt-1 text-[38px] leading-tight font-bold tracking-tight" [class]="g.my_net_paise > 0 ? 'text-hero-get' : 'text-hero-give'">{{ g.my_net_paise | money }}</p>
        }
        <div class="mt-4 grid grid-cols-2 gap-2.5">
          <div class="rounded-[calc(var(--t-radius)-8px)] bg-hero-chip px-3.5 py-3">
            <p class="hero-chip-label text-xs text-hero-muted">Group spent</p>
            <p class="num mt-0.5 text-lg font-bold">{{ g.total_spent_paise | money }}</p>
          </div>
          <div class="rounded-[calc(var(--t-radius)-8px)] bg-hero-chip px-3.5 py-3">
            <p class="hero-chip-label text-xs text-hero-muted">Your share</p>
            <p class="num mt-0.5 text-lg font-bold">{{ g.my_share_paise | money }}</p>
          </div>
        </div>
      </section>

      <div class="no-scrollbar mb-4 flex gap-2 overflow-x-auto pb-1" role="tablist">
        @for (t of tabs; track t.key) {
          <button type="button" role="tab" [attr.aria-selected]="tab() === t.key"
            class="min-h-9 shrink-0 rounded-full border px-3.5 py-1 text-sm font-medium transition"
            [class]="tab() === t.key ? 'border-accent bg-accent text-on-accent' : 'border-line text-muted'"
            (click)="setTab(t.key)">{{ t.label }}</button>
        }
      </div>

      @switch (tab()) {
        @case ('balances') {
          @if (g.debts.length === 0) {
            <div class="card p-8 text-center">
              <p class="font-semibold">No one owes anything</p>
              <p class="mt-1 text-sm text-muted">Add an expense and the balances show up here.</p>
            </div>
          } @else {
            <ul class="card divide-y divide-line overflow-hidden">
              @for (d of g.debts; track $index) {
                <li class="px-4 py-3">
                  <p class="text-sm">
                    <span class="font-semibold">{{ nameOf(d.from_member_id) }}</span>
                    {{ isMe(d.from_member_id) ? 'owe' : 'owes' }}
                    <span class="font-semibold">{{ nameOf(d.to_member_id) }}</span>
                  </p>
                  <div class="mt-1.5 flex flex-wrap items-center gap-2">
                    <span class="num mr-auto text-lg font-bold" [class]="isMe(d.from_member_id) ? 'amount-give' : isMe(d.to_member_id) ? 'amount-get' : ''">{{ d.amount_paise | money }}</span>
                    @if (isMe(d.from_member_id) && member(d.to_member_id)?.upi_id) {
                      <a class="btn-primary px-3 py-1.5 text-sm" [href]="payLink(d)" (click)="paidVia.set(d)">Pay with UPI</a>
                    }
                    <button class="btn-outline px-3 py-1.5 text-sm" (click)="openSettle(d)">
                      {{ isMe(d.to_member_id) ? 'Record payment' : 'Settle up' }}
                    </button>
                  </div>
                </li>
              }
            </ul>
            <p class="mt-2 px-1 text-xs text-muted">
              {{ g.simplify_debts ? 'Debts are simplified to the fewest payments. You can turn this off in group settings.' : 'Showing what each pair of people owes. Turn on "Simplify debts" in group settings for fewer payments.' }}
            </p>
            @if (paidVia(); as d) {
              <div class="card mt-3 flex items-center gap-3 p-4 text-sm" role="status">
                <span class="flex-1">Paid {{ nameOf(d.to_member_id) }} in your UPI app?</span>
                <button class="btn-primary px-3 py-1.5" (click)="openSettle(d); paidVia.set(null)">Mark as paid</button>
              </div>
            }
          }
        }
        @case ('expenses') {
          @if (feed() === null) {
            <div class="card h-40 animate-pulse bg-surface-2"></div>
          } @else if (feed()!.length === 0) {
            <div class="card p-8 text-center">
              <p class="font-semibold">No expenses yet</p>
              <p class="mt-1 text-sm text-muted">Tap “Add expense” when someone pays for the group.</p>
            </div>
          } @else {
            <ul class="card divide-y divide-line overflow-hidden">
              @for (item of feed(); track item.kind + item.id) {
                @if (item.kind === 'expense') {
                  @let e = item.expense;
                  <li>
                    <button class="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface-2" (click)="editExpense(e)">
                      <span class="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-surface-2 text-muted"><app-icon name="receipt" [size]="20" /></span>
                      <div class="min-w-0 flex-1">
                        <p class="truncate font-semibold">{{ e.description }}</p>
                        <p class="truncate text-xs text-muted">{{ paidSummary(e) }} · {{ e.expense_date | niceDate }}</p>
                      </div>
                      <div class="text-right">
                        @let mine = myPosition(e);
                        @if (mine === 0) {
                          <p class="text-xs text-muted">not involved</p>
                        } @else {
                          <p class="text-[11px] text-muted">{{ mine > 0 ? 'you lent' : 'you borrowed' }}</p>
                          <p class="num text-sm font-bold" [class]="mine > 0 ? 'amount-get' : 'amount-give'">{{ mine | money }}</p>
                        }
                      </div>
                    </button>
                  </li>
                } @else {
                  @let s = item.settlement;
                  <li class="flex items-center gap-3 px-4 py-3">
                    <span class="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-get-soft text-get"><app-icon name="swap" [size]="20" /></span>
                    <div class="min-w-0 flex-1">
                      <p class="truncate text-sm"><span class="font-semibold">{{ nameOf(s.from_member_id) }}</span> paid <span class="font-semibold">{{ nameOf(s.to_member_id) }}</span></p>
                      <p class="text-xs text-muted">{{ s.settled_on | niceDate }}{{ s.note ? ' · ' + s.note : '' }}</p>
                    </div>
                    <p class="num font-bold">{{ s.amount_paise | money }}</p>
                    <button class="btn-ghost px-2 py-1 text-muted" aria-label="Delete payment" (click)="deleteSettlement(s)"><app-icon name="trash" [size]="18" /></button>
                  </li>
                }
              }
            </ul>
          }
        }
        @case ('activity') {
          @if (activity() === null) {
            <div class="card h-40 animate-pulse bg-surface-2"></div>
          } @else {
            <ul class="card divide-y divide-line overflow-hidden">
              @for (a of activity(); track a.id) {
                <li class="flex items-center gap-3 px-4 py-3 text-sm">
                  <div class="min-w-0 flex-1">
                    <p>{{ a.summary }}</p>
                    <p class="text-xs text-muted">{{ when(a.created_at) }}</p>
                  </div>
                  @if (a.can_undo && a.subject_id) {
                    <button class="btn-outline px-3 py-1 text-sm" (click)="restore(a.subject_id)">Undo</button>
                  }
                </li>
              } @empty {
                <li class="p-6 text-center text-sm text-muted">Nothing yet.</li>
              }
            </ul>
          }
        }
        @case ('people') {
          <ul class="card mb-3 divide-y divide-line overflow-hidden">
            @for (m of g.members; track m.id) {
              <li class="flex items-center gap-3 px-4 py-3">
                <span class="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface-2 font-bold">{{ m.name.charAt(0).toUpperCase() }}</span>
                <div class="min-w-0 flex-1">
                  <p class="truncate font-semibold">{{ m.name }}{{ m.is_me ? ' (you)' : '' }}{{ m.role === 'owner' ? ' · admin' : '' }}</p>
                  <p class="truncate text-xs text-muted">{{ m.email }}{{ m.joined ? '' : ' · invited' }}</p>
                </div>
                <div class="text-right">
                  @if (m.net_paise === 0) {
                    <p class="text-xs text-muted">settled</p>
                  } @else {
                    <p class="num text-sm font-bold" [class]="m.net_paise > 0 ? 'amount-get' : 'amount-give'">{{ m.net_paise | money }}</p>
                    <p class="text-[11px] text-muted">{{ m.net_paise > 0 ? 'gets back' : 'owes' }}</p>
                  }
                </div>
                @if ((g.my_role === 'owner' && !m.is_me) || (m.is_me && m.role !== 'owner')) {
                  <button class="btn-ghost px-2 py-1 text-muted" [attr.aria-label]="m.is_me ? 'Leave group' : 'Remove ' + m.name" (click)="removeMember(m)">
                    <app-icon [name]="m.is_me ? 'logout' : 'trash'" [size]="18" />
                  </button>
                }
              </li>
            }
          </ul>
          <form class="card space-y-2 p-4" (submit)="$event.preventDefault(); addMember()" novalidate>
            <p class="font-semibold">Add someone</p>
            <div class="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[1fr_8rem_auto]">
              <input class="input" type="email" placeholder="friend@example.com" maxlength="255" autocomplete="off" aria-label="Email"
                [value]="newEmail()" (input)="newEmail.set($any($event.target).value)" />
              <input class="input hidden sm:block" placeholder="Name (opt.)" maxlength="100" autocomplete="off" aria-label="Name"
                [value]="newName()" (input)="newName.set($any($event.target).value)" />
              <button class="btn-primary px-4" type="submit" [disabled]="busy()">Add</button>
            </div>
            <p class="text-xs text-muted">They'll get an email. You can split with them right away.</p>
          </form>
          @if (peopleError()) { <p class="field-error mt-2" role="alert">{{ peopleError() }}</p> }
        }
      }

      <div class="h-20" aria-hidden="true"></div>
      @if (!undo()) {
      <button class="btn-primary fixed bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+5rem)] right-4 z-10 px-5 py-3 shadow-lg sm:bottom-6"
        (click)="addExpense()">+ Add expense</button>
      }

      <app-expense-form [open]="expenseOpen()" [groupId]="g.id" [members]="g.members" [myMemberId]="g.my_member_id"
        [expense]="editing()" (closed)="expenseOpen.set(false)" (saved)="onExpenseSaved($event)" />

      <app-sheet [open]="settleOpen()" title="Record a payment" (closed)="settleOpen.set(false)">
        <form class="space-y-4" (submit)="$event.preventDefault(); saveSettlement()" novalidate>
          <div class="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
            <div>
              <label class="label" for="s-from">Who paid</label>
              <select id="s-from" class="input" (change)="settleFrom.set(+$any($event.target).value)">
                @for (m of g.members; track m.id) { <option [value]="m.id" [selected]="m.id === settleFrom()">{{ m.is_me ? 'You' : m.name }}</option> }
              </select>
            </div>
            <span class="pb-3 text-muted">→</span>
            <div>
              <label class="label" for="s-to">Paid to</label>
              <select id="s-to" class="input" (change)="settleTo.set(+$any($event.target).value)">
                @for (m of g.members; track m.id) { <option [value]="m.id" [selected]="m.id === settleTo()">{{ m.is_me ? 'You' : m.name }}</option> }
              </select>
            </div>
          </div>
          <div class="grid grid-cols-[1fr_auto] gap-3">
            <div>
              <label class="label" for="s-amount">Amount (₹)</label>
              <input id="s-amount" class="input num py-3 text-2xl font-bold" inputmode="decimal" autocomplete="off"
                [value]="settleAmount()" (input)="settleAmount.set($any($event.target).value)" />
            </div>
            <div>
              <label class="label" for="s-date">Date</label>
              <input id="s-date" class="input py-3" type="date" [max]="today" [value]="settleDate()" (input)="settleDate.set($any($event.target).value)" />
            </div>
          </div>
          <input class="input" maxlength="255" placeholder="Note (optional): UPI, cash…" aria-label="Note" [value]="settleNote()" (input)="settleNote.set($any($event.target).value)" />
          @if (settleError()) { <p class="field-error" role="alert">{{ settleError() }}</p> }
          <button class="btn-got w-full py-3" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : 'Save payment' }}</button>
        </form>
      </app-sheet>

      <app-sheet [open]="settingsOpen()" title="Group settings" (closed)="settingsOpen.set(false)">
        <form class="space-y-4" (submit)="$event.preventDefault(); saveSettings()" novalidate>
          <div class="grid grid-cols-[4.5rem_1fr] gap-2">
            <div>
              <label class="label" for="gs-emoji">Icon</label>
              <input id="gs-emoji" class="input text-center text-xl" maxlength="4" [value]="editEmoji()" (input)="editEmoji.set($any($event.target).value)" />
            </div>
            <div>
              <label class="label" for="gs-name">Name</label>
              <input id="gs-name" class="input" maxlength="60" [value]="editName()" (input)="editName.set($any($event.target).value)" />
            </div>
          </div>
          <label class="flex cursor-pointer items-start gap-3">
            <input type="checkbox" class="mt-1 h-5 w-5 accent-[var(--t-accent)]" [checked]="editSimplify()" (change)="editSimplify.set(!editSimplify())" />
            <span><span class="font-semibold">Simplify debts</span><br />
              <span class="text-sm text-muted">If A owes B and B owes C, A pays C directly. Fewer payments, same totals.</span></span>
          </label>
          @if (settingsError()) { <p class="field-error" role="alert">{{ settingsError() }}</p> }
          <button class="btn-primary w-full py-3" type="submit" [disabled]="busy()">Save</button>
          @if (g.my_role === 'owner') {
            <button type="button" class="btn-ghost w-full text-give" (click)="deleteGroup()" [disabled]="busy()">
              {{ confirmDelete() ? 'Tap again to delete the group for everyone' : 'Delete group' }}
            </button>
          }
        </form>
      </app-sheet>

      @if (undo(); as u) {
        <div class="fixed inset-x-3 bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+5rem)] z-30 mx-auto flex max-w-md items-center gap-3 rounded-card bg-ink px-4 py-3 text-sm text-canvas shadow-xl sm:bottom-6" role="status">
          <span class="flex-1 truncate">Deleted “{{ u.description }}”</span>
          <button class="font-bold underline" (click)="restore(u.id)">Undo</button>
        </div>
      }
    }
  `,
})
export class GroupPage {
  readonly id = input.required<string>();

  private api = inject(ApiService);
  private router = inject(Router);
  protected readonly today = todayISO();
  protected readonly tabs: { key: Tab; label: string }[] = [
    { key: 'balances', label: 'Balances' },
    { key: 'expenses', label: 'Expenses' },
    { key: 'activity', label: 'Activity' },
    { key: 'people', label: 'People' },
  ];

  protected readonly group = signal<GroupDetail | null>(null);
  protected readonly error = signal('');
  protected readonly tab = signal<Tab>('balances');
  protected readonly expenses = signal<GroupExpense[] | null>(null);
  protected readonly settlements = signal<GroupSettlement[]>([]);
  protected readonly activity = signal<GroupActivity[] | null>(null);
  protected readonly busy = signal(false);

  protected readonly expenseOpen = signal(false);
  protected readonly editing = signal<GroupExpense | null>(null);
  protected readonly undo = signal<GroupExpense | null>(null);
  private undoTimer?: ReturnType<typeof setTimeout>;

  protected readonly paidVia = signal<Debt | null>(null);
  protected readonly settleOpen = signal(false);
  protected readonly settleFrom = signal(0);
  protected readonly settleTo = signal(0);
  protected readonly settleAmount = signal('');
  protected readonly settleDate = signal(todayISO());
  protected readonly settleNote = signal('');
  protected readonly settleError = signal('');

  protected readonly settingsOpen = signal(false);
  protected readonly editName = signal('');
  protected readonly editEmoji = signal('');
  protected readonly editSimplify = signal(true);
  protected readonly settingsError = signal('');
  protected readonly confirmDelete = signal(false);

  protected readonly newEmail = signal('');
  protected readonly newName = signal('');
  protected readonly peopleError = signal('');

  protected readonly feed = computed<FeedItem[] | null>(() => {
    const ex = this.expenses();
    if (ex === null) return null;
    const items: FeedItem[] = [
      ...ex.map((e) => ({ kind: 'expense' as const, date: e.expense_date, id: e.id, expense: e })),
      ...this.settlements().map((s) => ({ kind: 'settlement' as const, date: s.settled_on, id: s.id, settlement: s })),
    ];
    return items.sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  });

  private get groupId(): number {
    return Number(this.id());
  }

  ngOnInit(): void {
    this.reload();
  }

  private reload(): void {
    this.api.group(this.groupId).subscribe({
      next: (g) => this.group.set(g),
      error: (err) => this.error.set(parseError(err).message),
    });
    if (this.tab() === 'expenses' || this.expenses() !== null) this.loadExpenses();
    if (this.tab() === 'activity' || this.activity() !== null) this.loadActivity();
  }

  private loadExpenses(): void {
    this.api.groupExpenses(this.groupId).subscribe({
      next: (r) => {
        this.expenses.set(r.expenses);
        this.settlements.set(r.settlements);
      },
      error: (err) => this.error.set(parseError(err).message),
    });
  }

  private loadActivity(): void {
    this.api.groupActivity(this.groupId).subscribe({
      next: (a) => this.activity.set(a),
      error: (err) => this.error.set(parseError(err).message),
    });
  }

  protected setTab(t: Tab): void {
    this.tab.set(t);
    if (t === 'expenses' && this.expenses() === null) this.loadExpenses();
    if (t === 'activity') this.loadActivity();
  }

  protected member(id: number): GroupMember | undefined {
    return this.group()?.members.find((m) => m.id === id);
  }

  protected isMe(id: number): boolean {
    return this.group()?.my_member_id === id;
  }

  protected nameOf(id: number): string {
    if (this.isMe(id)) return 'You';
    return this.member(id)?.name ?? 'Someone';
  }

  protected paidSummary(e: GroupExpense): string {
    const payers = e.splits.filter((s) => s.paid_paise > 0);
    if (payers.length === 1) return `${this.nameOf(payers[0].member_id)} paid ${formatPaise(payers[0].paid_paise)}`;
    return `${payers.length} people paid ${formatPaise(e.amount_paise)}`;
  }

  /** > 0: you lent this much on the expense; < 0: you borrowed. */
  protected myPosition(e: GroupExpense): number {
    const me = e.splits.find((s) => s.member_id === this.group()?.my_member_id);
    return me ? me.paid_paise - me.owed_paise : 0;
  }

  protected payLink(d: Debt): string {
    const to = this.member(d.to_member_id)!;
    return upiLink(to.upi_id!, to.name, d.amount_paise, `${this.group()!.name} via Udhaari`);
  }

  protected when(iso: string): string {
    const d = new Date(iso);
    return d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  }

  addExpense(): void {
    this.editing.set(null);
    this.expenseOpen.set(true);
  }

  editExpense(e: GroupExpense): void {
    this.editing.set(e);
    this.expenseOpen.set(true);
  }

  onExpenseSaved(ev: { deleted?: GroupExpense }): void {
    this.expenseOpen.set(false);
    if (ev.deleted) {
      this.undo.set(ev.deleted);
      clearTimeout(this.undoTimer);
      this.undoTimer = setTimeout(() => this.undo.set(null), 8000);
    }
    this.reload();
  }

  restore(expenseId: number): void {
    this.undo.set(null);
    this.api.restoreExpense(this.groupId, expenseId).subscribe({
      next: () => this.reload(),
      error: (err) => this.error.set(parseError(err).message),
    });
  }

  openSettle(d: Debt): void {
    this.settleFrom.set(d.from_member_id);
    this.settleTo.set(d.to_member_id);
    this.settleAmount.set(String(d.amount_paise / 100));
    this.settleDate.set(todayISO());
    this.settleNote.set('');
    this.settleError.set('');
    this.settleOpen.set(true);
  }

  saveSettlement(): void {
    const amount = rupeesToPaise(this.settleAmount() || '0');
    if (!Number.isFinite(amount) || amount <= 0) return this.settleError.set('Enter the amount.');
    if (this.settleFrom() === this.settleTo()) return this.settleError.set('Pick two different people.');
    this.busy.set(true);
    this.api
      .settle(this.groupId, {
        from_member_id: this.settleFrom(),
        to_member_id: this.settleTo(),
        amount_paise: amount,
        settled_on: this.settleDate(),
        note: this.settleNote().trim() || null,
      })
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.settleOpen.set(false);
          this.paidVia.set(null);
          this.reload();
        },
        error: (err) => {
          const p = parseError(err);
          this.busy.set(false);
          this.settleError.set(Object.values(p.fields)[0] ?? p.message);
        },
      });
  }

  deleteSettlement(s: GroupSettlement): void {
    this.api.deleteSettlement(this.groupId, s.id).subscribe({
      next: () => this.reload(),
      error: (err) => this.error.set(parseError(err).message),
    });
  }

  openSettings(): void {
    const g = this.group()!;
    this.editName.set(g.name);
    this.editEmoji.set(g.emoji ?? '');
    this.editSimplify.set(g.simplify_debts);
    this.settingsError.set('');
    this.confirmDelete.set(false);
    this.settingsOpen.set(true);
  }

  saveSettings(): void {
    if (!this.editName().trim()) return this.settingsError.set('Give the group a name.');
    this.busy.set(true);
    this.api
      .updateGroup(this.groupId, { name: this.editName().trim(), emoji: this.editEmoji().trim() || null, simplify_debts: this.editSimplify() })
      .subscribe({
        next: (g) => {
          this.busy.set(false);
          this.group.set(g);
          this.settingsOpen.set(false);
        },
        error: (err) => {
          const p = parseError(err);
          this.busy.set(false);
          this.settingsError.set(Object.values(p.fields)[0] ?? p.message);
        },
      });
  }

  deleteGroup(): void {
    if (!this.confirmDelete()) return this.confirmDelete.set(true);
    this.busy.set(true);
    this.api.deleteGroup(this.groupId).subscribe({
      next: () => this.router.navigate(['/groups']),
      error: (err) => {
        this.busy.set(false);
        this.settingsError.set(parseError(err).message);
      },
    });
  }

  addMember(): void {
    const problem = emailProblem(this.newEmail());
    if (problem) return this.peopleError.set(problem);
    this.busy.set(true);
    this.peopleError.set('');
    this.api.addGroupMember(this.groupId, normalizeEmail(this.newEmail()), this.newName().trim()).subscribe({
      next: (g) => {
        this.busy.set(false);
        this.group.set(g);
        this.newEmail.set('');
        this.newName.set('');
      },
      error: (err) => {
        const p = parseError(err);
        this.busy.set(false);
        this.peopleError.set(Object.values(p.fields)[0] ?? p.message);
      },
    });
  }

  removeMember(m: GroupMember): void {
    this.peopleError.set('');
    this.api.removeGroupMember(this.groupId, m.id).subscribe({
      next: () => (m.is_me ? this.router.navigate(['/groups']) : this.reload()),
      error: (err) => {
        const p = parseError(err);
        this.peopleError.set(Object.values(p.fields)[0] ?? p.message);
      },
    });
  }
}
