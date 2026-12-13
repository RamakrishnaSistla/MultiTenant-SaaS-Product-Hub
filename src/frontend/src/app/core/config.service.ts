import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

export interface AppConfig {
  apiBaseUrl: string;
  appName: string;
}

/** Runtime configuration (public/config.json) so one build can be deployed to every environment. */
@Injectable({ providedIn: 'root' })
export class ConfigService {
  private readonly http = inject(HttpClient);
  private readonly _config = signal<AppConfig>({ apiBaseUrl: '', appName: 'ProductHub' });
  readonly config = this._config.asReadonly();

  get apiBase(): string {
    return this._config().apiBaseUrl.replace(/\/$/, '');
  }

  async load(): Promise<void> {
    try {
      this._config.set(await firstValueFrom(this.http.get<AppConfig>('/config.json')));
    } catch {
      /* defaults are fine for local development */
    }
  }
}
