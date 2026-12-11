import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '../../shared/icon';

/** Back link (Settings list by default) + the sub-page's title. */
@Component({
  selector: 'app-subpage-header',
  imports: [RouterLink, Icon],
  template: `
    <div class="mb-5 flex items-center gap-2">
      <a [routerLink]="back()" [attr.aria-label]="back() === '/settings' ? 'Back to settings' : 'Back'"
         class="-ml-2 grid h-11 w-11 place-items-center rounded-full text-ink hover:bg-surface-2">
        <app-icon name="back" [size]="22" [stroke]="2" />
      </a>
      <h1 class="font-display text-2xl font-bold tracking-tight">{{ title() }}</h1>
    </div>
  `,
})
export class SubpageHeader {
  readonly title = input.required<string>();
  readonly back = input('/settings');
}
