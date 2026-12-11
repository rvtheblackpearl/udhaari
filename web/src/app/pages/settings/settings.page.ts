import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { ThemeService } from '../../core/theme.service';
import { Icon } from '../../shared/icon';

/** The Settings list: each row opens its own screen. */
@Component({
  selector: 'app-settings-page',
  imports: [RouterLink, Icon],
  template: `
    <h1 class="mb-5 font-display text-2xl font-bold tracking-tight">Settings</h1>

    <a routerLink="profile" class="card mb-6 flex items-center gap-3.5 p-4 hover:bg-surface-2">
      <span class="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-accent font-display text-xl font-bold text-on-accent">{{ initial() }}</span>
      <div class="min-w-0 flex-1">
        <p class="truncate font-display text-lg font-bold">{{ auth.user()?.name }}</p>
        <p class="truncate text-sm text-muted">{{ auth.user()?.email }}</p>
      </div>
      <app-icon name="next" class="text-muted" />
    </a>

    @for (group of groups(); track group.title) {
      <section class="mb-6" [attr.aria-label]="group.title">
        <h2 class="mb-2 px-1 text-xs font-semibold tracking-wider text-muted uppercase">{{ group.title }}</h2>
        <ul class="card divide-y divide-line overflow-hidden">
          @for (row of group.rows; track row.title) {
            <li>
              <a [routerLink]="row.link" class="flex min-h-16 items-center gap-3.5 px-4 py-3 hover:bg-surface-2">
                <span class="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-surface-2 text-ink">
                  <app-icon [name]="row.icon" />
                </span>
                <div class="min-w-0 flex-1">
                  <p class="font-medium">{{ row.title }}</p>
                  <p class="truncate text-sm text-muted">{{ row.subtitle }}</p>
                </div>
                <app-icon name="next" class="text-muted" />
              </a>
            </li>
          }
        </ul>
      </section>
    }

    <button type="button" (click)="auth.logout()" class="btn-outline mb-6 w-full text-give">
      <app-icon name="logout" />Log out
    </button>

    <p class="text-center text-xs text-muted">Udhaari · v1.0 · <a routerLink="/privacy" class="underline">Privacy</a></p>
  `,
})
export class SettingsPage {
  protected readonly auth = inject(AuthService);
  private readonly theme = inject(ThemeService);

  protected readonly initial = computed(() => (this.auth.user()?.name ?? '?').charAt(0).toUpperCase());
  protected readonly groups = computed(() => [
    {
      title: 'Preferences',
      rows: [{ title: 'Appearance', subtitle: `Theme: ${this.theme.current().name}`, icon: 'palette', link: 'appearance' }],
    },
    {
      title: 'Security',
      rows: [{ title: 'Account & security', subtitle: 'Password, signed-in devices', icon: 'lock', link: 'account' }],
    },
  ]);
}
