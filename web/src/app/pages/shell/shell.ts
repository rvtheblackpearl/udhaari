import { Component } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Icon } from '../../shared/icon';

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Icon],
  template: `
    <header class="sticky top-0 z-20 border-b border-line bg-canvas/85 backdrop-blur">
      <div class="mx-auto flex h-14 max-w-3xl items-center gap-3 px-4">
        <a routerLink="/" class="flex items-center gap-2">
          <span class="grid h-8 w-8 place-items-center rounded-[10px] bg-accent font-bold text-on-accent">₹</span>
          <span class="font-display text-lg font-bold tracking-tight">Udhaari</span>
        </a>
        <nav class="ml-6 hidden gap-1 sm:flex" aria-label="Main">
          @for (l of links; track l.path) {
            <a [routerLink]="l.path" routerLinkActive="bg-surface-2 !text-ink" [routerLinkActiveOptions]="{ exact: l.exact }"
               class="rounded-btn px-3 py-1.5 text-sm font-medium text-muted hover:bg-surface-2">{{ l.label }}</a>
          }
        </nav>
        <a routerLink="/settings" routerLinkActive="bg-surface-2 !text-ink" aria-label="Settings"
           class="ml-auto grid h-11 w-11 place-items-center rounded-full text-muted transition hover:bg-surface-2 hover:text-ink">
          <app-icon name="settings" [size]="22" />
        </a>
      </div>
    </header>

    <main class="mx-auto max-w-3xl px-4 pt-4 pb-32 sm:pb-10">
      <router-outlet />
    </main>

    <!-- Mobile bottom nav -->
    <nav aria-label="Main" class="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-20 grid grid-cols-3 gap-1 rounded-card border border-line bg-surface/95 p-1.5 shadow-lg shadow-black/5 backdrop-blur sm:hidden">
      @for (l of links; track l.path) {
        <a [routerLink]="l.path" routerLinkActive="bg-accent !text-on-accent" [routerLinkActiveOptions]="{ exact: l.exact }"
           class="flex h-12 items-center justify-center gap-2 rounded-btn text-sm font-semibold text-muted transition">
          <app-icon [name]="l.icon" [size]="19" />{{ l.label }}
        </a>
      }
    </nav>
  `,
})
export class Shell {
  protected readonly links = [
    { path: '/', label: 'Ledger', icon: 'book', exact: true },
    { path: '/people', label: 'People', icon: 'people', exact: false },
    { path: '/groups', label: 'Groups', icon: 'group', exact: false },
  ];
}
