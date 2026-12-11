import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

/** Plain-language privacy note. Public: linked from sign-up, Settings and the mobile app. */
@Component({
  selector: 'app-privacy-page',
  imports: [RouterLink],
  template: `
    <main class="mx-auto max-w-2xl px-5 py-10">
      <a routerLink="/" class="text-sm font-semibold text-accent hover:underline">← Udhaari</a>
      <h1 class="mt-4 font-display text-3xl font-bold">Privacy</h1>
      <p class="mt-1 text-sm text-muted">Last updated 11 December 2026</p>

      <div class="mt-8 space-y-6 leading-relaxed">
        <section>
          <h2 class="font-display text-lg font-bold">What we keep</h2>
          <p class="mt-1 text-muted">Your name, email and a securely hashed password; the people you add (name, and phone
            and note if you give them); and your entries (amounts, dates, notes). Only you can see your ledger.</p>
        </section>
        <section>
          <h2 class="font-display text-lg font-bold">Smart import and voice</h2>
          <p class="mt-1 text-muted">When you use Smart import, the text you paste is sent to an AI provider (currently
            Groq) to turn it into entries. When you use voice input, the recording is sent to a speech-to-text provider
            (currently Groq) and turned into text. We don't store your recordings, and nothing is saved to your ledger
            until you review and confirm it. Don't use these features for notes you don't want shared with that provider.</p>
        </section>
        <section>
          <h2 class="font-display text-lg font-bold">What we don't do</h2>
          <p class="mt-1 text-muted">No ads, no selling or sharing your data, no tracking or analytics scripts. Fonts are
            served from our own server.</p>
        </section>
        <section>
          <h2 class="font-display text-lg font-bold">Security</h2>
          <p class="mt-1 text-muted">Everything travels over HTTPS. The database isn't reachable from the internet and is
            backed up every night. You can sign out of every device from Settings → Account & security.</p>
        </section>
        <section>
          <h2 class="font-display text-lg font-bold">Your choices</h2>
          <p class="mt-1 text-muted">You can edit or delete any person or entry at any time. To delete your account and
            all its data, email the address below and it will be removed.</p>
        </section>
        <section>
          <h2 class="font-display text-lg font-bold">Contact</h2>
          <p class="mt-1 text-muted">Questions: <a class="font-semibold text-accent" href="mailto:privacy@techrokket.com">privacy&#64;techrokket.com</a></p>
        </section>
      </div>
    </main>
  `,
})
export class PrivacyPage {}
