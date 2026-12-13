import { Injectable, effect, signal } from '@angular/core';

/** Light / dark theme. PrimeNG and Tailwind both key off the `app-dark` class on <html>. */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  readonly dark = signal<boolean>(this.initial());

  constructor() {
    effect(() => {
      document.documentElement.classList.toggle('app-dark', this.dark());
      localStorage.setItem('ph.theme', this.dark() ? 'dark' : 'light');
    });
  }

  toggle() { this.dark.update((d) => !d); }

  private initial(): boolean {
    const saved = localStorage.getItem('ph.theme');
    return saved ? saved === 'dark' : window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  }
}
