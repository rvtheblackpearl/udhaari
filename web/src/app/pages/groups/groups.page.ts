import { Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ApiService, parseError } from '../../core/api.service';
import { emailProblem, normalizeEmail } from '../../core/email';
import { AuthService } from '../../core/auth.service';
import { GroupSummary } from '../../core/models';
import { MoneyPipe } from '../../shared/money.pipe';
import { Sheet } from '../../shared/sheet';

const EMOJIS = ['✈️', '🏠', '🍕', '🎉', '🚗', '🏔️', '💼', '❤️'];

@Component({
  selector: 'app-groups-page',
  imports: [RouterLink, MoneyPipe, Sheet],
  template: `
    <div class="mb-4 flex items-center justify-between">
      <h1 class="font-display text-2xl font-bold tracking-tight">Groups</h1>
      <button class="btn-primary px-3 py-1.5 text-sm" (click)="openCreate()">+ New group</button>
    </div>

    @if (error()) {
      <p class="card p-4 text-sm text-give">{{ error() }}</p>
    } @else if (groups() === null) {
      <div class="space-y-2">
        @for (i of [1, 2]; track i) { <div class="card h-16 animate-pulse bg-surface-2"></div> }
      </div>
    } @else if (groups()!.length === 0) {
      <div class="card p-8 text-center">
        <p class="text-3xl">🧾</p>
        <p class="mt-2 font-semibold">Split bills with friends</p>
        <p class="mx-auto mt-1 max-w-sm text-sm text-muted">
          Make a group for a trip, your flat or a dinner. Add people by email, log who paid, and Udhaari works out who owes whom.
        </p>
        <button class="btn-primary mt-4" (click)="openCreate()">Create a group</button>
      </div>
    } @else {
      <ul class="card divide-y divide-line overflow-hidden">
        @for (g of groups(); track g.id) {
          <li>
            <a [routerLink]="['/groups', g.id]" class="flex items-center gap-3 px-4 py-3 hover:bg-surface-2">
              <span class="grid h-11 w-11 shrink-0 place-items-center rounded-[12px] bg-surface-2 text-xl">{{ g.emoji || '👥' }}</span>
              <div class="min-w-0 flex-1">
                <p class="truncate font-semibold">{{ g.name }}</p>
                <p class="text-xs text-muted">{{ g.members_count }} {{ g.members_count === 1 ? 'person' : 'people' }}</p>
              </div>
              <div class="text-right">
                @if (g.my_net_paise === 0) {
                  <p class="text-sm font-medium text-muted">Settled ✓</p>
                } @else {
                  <p class="num font-bold" [class]="g.my_net_paise > 0 ? 'amount-get' : 'amount-give'">{{ g.my_net_paise | money }}</p>
                  <p class="text-[11px] text-muted">{{ g.my_net_paise > 0 ? 'you get back' : 'you owe' }}</p>
                }
              </div>
            </a>
          </li>
        }
      </ul>
    }

    <app-sheet [open]="creating()" title="New group" (closed)="creating.set(false)">
      <form class="space-y-4" (submit)="$event.preventDefault(); create()" novalidate>
        <div>
          <label class="label" for="g-name">Group name</label>
          <input id="g-name" class="input" maxlength="60" placeholder="Manali trip, Flat 302, Goa…" autocomplete="off"
            [value]="name()" (input)="name.set($any($event.target).value)" />
          @if (fields()['name']; as e) { <p class="field-error">{{ e }}</p> }
        </div>
        <div class="flex flex-wrap gap-2" role="radiogroup" aria-label="Icon">
          @for (e of emojis; track e) {
            <button type="button" class="grid h-11 w-11 place-items-center rounded-[12px] border text-xl transition"
              [class]="emoji() === e ? 'border-accent bg-surface-2' : 'border-line'" [attr.aria-checked]="emoji() === e" role="radio"
              (click)="emoji.set(e)">{{ e }}</button>
          }
        </div>

        <div>
          <p class="label">People</p>
          <p class="mb-2 text-xs text-muted">Add them by email. They'll get an invite and see the group when they sign up. You can split with them right away.</p>
          <ul class="mb-2 space-y-1.5">
            <li class="flex items-center gap-2 rounded-btn bg-surface-2 px-3 py-2 text-sm">
              <span class="font-semibold">{{ auth.user()?.name }}</span><span class="text-muted">(you)</span>
            </li>
            @for (p of people(); track p.email; let i = $index) {
              <li class="flex items-center gap-2 rounded-btn bg-surface-2 px-3 py-2 text-sm">
                <span class="min-w-0 flex-1 truncate"><span class="font-semibold">{{ p.name || p.email.split('@')[0] }}</span>
                  <span class="text-muted"> · {{ p.email }}</span></span>
                <button type="button" class="btn-ghost px-2 py-1" (click)="removePerson(i)" [attr.aria-label]="'Remove ' + p.email">✕</button>
              </li>
            }
          </ul>
          <div class="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[1fr_8rem_auto]">
            <input class="input" type="email" placeholder="friend@example.com" maxlength="255" autocomplete="off" aria-label="Email"
              [value]="newEmail()" (input)="newEmail.set($any($event.target).value)" (keydown.enter)="$event.preventDefault(); addPerson()" />
            <input class="input hidden sm:block" placeholder="Name (opt.)" maxlength="100" autocomplete="off" aria-label="Name"
              [value]="newName()" (input)="newName.set($any($event.target).value)" (keydown.enter)="$event.preventDefault(); addPerson()" />
            <button type="button" class="btn-outline px-3" (click)="addPerson()">Add</button>
          </div>
          @if (personError()) { <p class="field-error">{{ personError() }}</p> }
        </div>

        @if (formError()) { <p class="field-error" role="alert">{{ formError() }}</p> }
        <button class="btn-primary w-full py-3" type="submit" [disabled]="saving()">{{ saving() ? 'Creating…' : 'Create group' }}</button>
      </form>
    </app-sheet>
  `,
})
export class GroupsPage {
  private api = inject(ApiService);
  private router = inject(Router);
  protected readonly auth = inject(AuthService);
  protected readonly emojis = EMOJIS;

  protected readonly groups = signal<GroupSummary[] | null>(null);
  protected readonly error = signal('');
  protected readonly creating = signal(false);
  protected readonly name = signal('');
  protected readonly emoji = signal(EMOJIS[0]);
  protected readonly people = signal<{ email: string; name: string }[]>([]);
  protected readonly newEmail = signal('');
  protected readonly newName = signal('');
  protected readonly personError = signal('');
  protected readonly fields = signal<Record<string, string>>({});
  protected readonly formError = signal('');
  protected readonly saving = signal(false);

  constructor() {
    this.api.groups().subscribe({
      next: (g) => this.groups.set(g),
      error: (err) => this.error.set(parseError(err).message),
    });
  }

  openCreate(): void {
    this.name.set('');
    this.people.set([]);
    this.newEmail.set('');
    this.newName.set('');
    this.fields.set({});
    this.formError.set('');
    this.personError.set('');
    this.creating.set(true);
  }

  addPerson(): boolean {
    const raw = this.newEmail().trim();
    if (!raw) return true;
    const problem = emailProblem(raw);
    if (problem) {
      this.personError.set(problem);
      return false;
    }
    const email = normalizeEmail(raw);
    if (email === this.auth.user()?.email || this.people().some((p) => p.email === email)) {
      this.personError.set('Already in the group.');
      return false;
    }
    this.people.update((list) => [...list, { email, name: this.newName().trim() }]);
    this.newEmail.set('');
    this.newName.set('');
    this.personError.set('');
    return true;
  }

  removePerson(i: number): void {
    this.people.update((list) => list.filter((_, j) => j !== i));
  }

  create(): void {
    if (!this.addPerson()) return; // an email typed but not added yet counts
    if (!this.name().trim()) {
      this.fields.set({ name: 'Give the group a name.' });
      return;
    }
    this.saving.set(true);
    this.fields.set({});
    this.formError.set('');
    this.api.createGroup(this.name().trim(), this.emoji(), this.people()).subscribe({
      next: (g) => {
        this.saving.set(false);
        this.creating.set(false);
        this.router.navigate(['/groups', g.id]);
      },
      error: (err) => {
        const p = parseError(err);
        this.saving.set(false);
        this.fields.set(p.fields);
        this.formError.set(Object.keys(p.fields).some((k) => k !== 'name') || !Object.keys(p.fields).length ? p.message : '');
      },
    });
  }
}
