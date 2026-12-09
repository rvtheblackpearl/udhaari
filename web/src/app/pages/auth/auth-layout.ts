import { Component, input } from '@angular/core';

@Component({
  selector: 'app-auth-layout',
  template: `
    <div class="flex min-h-dvh flex-col items-center justify-center px-5 py-10">
      <div class="mb-8 flex items-center gap-3">
        <span class="grid h-12 w-12 place-items-center rounded-[14px] bg-accent text-2xl font-bold text-on-accent">₹</span>
        <div>
          <p class="font-display text-2xl font-bold tracking-tight">Udhaari</p>
          <p class="text-sm text-muted">Track who owes whom</p>
        </div>
      </div>
      <div class="card w-full max-w-sm p-6 sm:p-8">
        <h1 class="font-display text-xl font-bold">{{ title() }}</h1>
        <p class="mt-1 mb-6 text-sm text-muted">{{ subtitle() }}</p>
        <ng-content />
      </div>
    </div>
  `,
})
export class AuthLayout {
  readonly title = input.required<string>();
  readonly subtitle = input('');
}
