import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ApiService, parseError } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { Contact, Dashboard } from '../../core/models';
import { ContactForm } from '../../shared/contact-form';
import { Icon } from '../../shared/icon';
import { MoneyPipe, NiceDatePipe } from '../../shared/money.pipe';

@Component({
  selector: 'app-dashboard-page',
  imports: [RouterLink, MoneyPipe, NiceDatePipe, ContactForm, Icon],
  template: `
    <div class="mb-4 flex items-end justify-between">
      <div>
        <p class="text-sm text-muted">{{ today }}</p>
        <h1 class="font-display text-[26px] leading-tight font-bold tracking-tight">Hi, {{ firstName() }}</h1>
      </div>
      <a routerLink="/settings/profile" aria-label="Your profile" class="grid h-11 w-11 place-items-center rounded-full bg-accent font-bold text-on-accent">
        {{ initial() }}
      </a>
    </div>

    @if (error()) {
      <div class="card mb-4 p-4 text-sm text-give">
        {{ error() }} <button class="ml-2 font-semibold underline" (click)="load()">Try again</button>
      </div>
    }

    @if (data(); as d) {
      <section class="mb-6 rounded-card bg-hero p-5 text-on-hero" aria-label="Summary">
        <p class="text-xs font-medium tracking-wide text-hero-muted uppercase">Net balance</p>
        <p class="num mt-1 text-[38px] leading-tight font-bold tracking-tight">
          {{ d.net_paise > 0 ? '+' : d.net_paise < 0 ? '−' : '' }}{{ d.net_paise | money }}
        </p>
        @if (d.to_get_paise + d.to_give_paise > 0) {
          <div class="mt-4 flex h-2 overflow-hidden rounded-full bg-hero-chip" aria-hidden="true">
            <div class="bg-hero-get" [style.width.%]="getShare()"></div>
            <div class="flex-1 bg-hero-give"></div>
          </div>
        }
        <div class="mt-4 grid grid-cols-2 gap-2.5">
          <div class="rounded-[calc(var(--t-radius)-8px)] bg-hero-chip px-3.5 py-3">
            <p class="hero-chip-label text-xs text-hero-muted">You will get</p>
            <p class="num mt-0.5 text-lg font-bold text-hero-get">{{ d.to_get_paise | money }}</p>
          </div>
          <div class="rounded-[calc(var(--t-radius)-8px)] bg-hero-chip px-3.5 py-3">
            <p class="hero-chip-label text-xs text-hero-muted">You will give</p>
            <p class="num mt-0.5 text-lg font-bold text-hero-give">{{ d.to_give_paise | money }}</p>
          </div>
        </div>
      </section>

      <a routerLink="/ask" class="card mb-3 flex items-center gap-3 px-4 py-3 text-muted hover:bg-surface-2" aria-label="Ask your ledger">
        <app-icon name="sparkle" [size]="18" />
        <span class="flex-1 truncate text-sm">Ask your ledger… “Who owes me the most?”</span>
        <app-icon name="mic" [size]="18" />
      </a>

      <div class="mb-5 grid grid-cols-2 gap-2.5">
        <button class="btn-outline" (click)="adding.set(true)">
          <app-icon name="plus" [size]="18" [stroke]="2.2" />New person
        </button>
        <a routerLink="/import" class="btn-outline">
          <app-icon name="sparkle" [size]="18" />Smart import
        </a>
      </div>

      <h2 class="mb-2 font-display text-lg font-bold">Recent</h2>

      @if (d.recent.length === 0) {
        <div class="card p-8 text-center">
          <p class="font-display text-lg font-semibold">No entries yet</p>
          <p class="mt-1 text-sm text-muted">Add a person, or paste your old notes and let Udhaari read them.</p>
          <div class="mt-4 flex flex-wrap justify-center gap-2">
            <button class="btn-primary" (click)="adding.set(true)">Add your first person</button>
            <a routerLink="/import" class="btn-outline"><app-icon name="sparkle" [size]="18" />Import notes</a>
          </div>
        </div>
      } @else {
        <ul class="card divide-y divide-line overflow-hidden">
          @for (e of d.recent; track e.id) {
            <li>
              <a [routerLink]="['/people', e.contact_id]" class="flex items-center gap-3 px-4 py-3 hover:bg-surface-2">
                <span class="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-surface-2 font-semibold">
                  {{ e.contact_name?.charAt(0)?.toUpperCase() }}
                </span>
                <div class="min-w-0 flex-1">
                  <p class="truncate font-medium">{{ e.contact_name }}</p>
                  <p class="truncate text-xs text-muted">
                    @if (e.note) { {{ e.note }} · }{{ e.entry_date | niceDate }}
                  </p>
                </div>
                <p class="num font-bold whitespace-nowrap" [class]="e.type === 'gave' ? 'text-give' : 'text-get'">
                  {{ e.type === 'gave' ? 'Gave' : 'Got' }} {{ e.amount_paise | money }}
                </p>
              </a>
            </li>
          }
        </ul>
      }
    } @else if (!error()) {
      <div class="h-56 animate-pulse rounded-card bg-surface-2"></div>
      <div class="mt-6 h-64 animate-pulse rounded-card bg-surface-2"></div>
    }

    <app-contact-form [open]="adding()" (closed)="adding.set(false)" (saved)="onAdded($event)" />
  `,
})
export class DashboardPage {
  private api = inject(ApiService);
  private auth = inject(AuthService);
  private router = inject(Router);

  protected readonly data = signal<Dashboard | null>(null);
  protected readonly error = signal('');
  protected readonly adding = signal(false);
  protected readonly today = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' });
  protected readonly firstName = computed(() => this.auth.user()?.name?.split(' ')[0] ?? '');
  protected readonly initial = computed(() => this.firstName().charAt(0).toUpperCase() || '₹');
  protected readonly getShare = computed(() => {
    const d = this.data();
    const total = (d?.to_get_paise ?? 0) + (d?.to_give_paise ?? 0);
    return total ? Math.round(((d?.to_get_paise ?? 0) / total) * 100) : 50;
  });

  constructor() {
    this.load();
  }

  load(): void {
    this.error.set('');
    this.api.dashboard().subscribe({
      next: (d) => this.data.set(d),
      error: (err) => this.error.set(parseError(err).message),
    });
  }

  onAdded(c: Contact): void {
    this.adding.set(false);
    this.router.navigate(['/people', c.id]);
  }
}
