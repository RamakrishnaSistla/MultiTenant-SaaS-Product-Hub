import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { MessageService } from 'primeng/api';

export interface AppNotification {
  id: number;
  severity: 'success' | 'info' | 'warn' | 'error';
  title: string;
  detail?: string;
  at: Date;
  read: boolean;
}

/** Turns an API problem-details response into a readable message. */
export function errorMessage(err: unknown): string {
  if (err instanceof HttpErrorResponse) {
    const b = err.error as { detail?: string; title?: string; errors?: Record<string, string[]> } | null;
    if (b?.errors) return Object.values(b.errors).flat().join(' ');
    if (b?.detail) return b.detail;
    if (b?.title) return b.title;
    if (err.status === 0) return 'Cannot reach the server. Is the backend running?';
    return `${err.status} ${err.statusText}`;
  }
  return err instanceof Error ? err.message : 'Something went wrong.';
}

/** Toasts plus a persistent list shown in the notification bell. */
@Injectable({ providedIn: 'root' })
export class NotificationService {
  private readonly toast = inject(MessageService);
  private seq = 0;
  readonly items = signal<AppNotification[]>([]);

  private push(severity: AppNotification['severity'], title: string, detail?: string) {
    this.toast.add({ severity, summary: title, detail, life: severity === 'error' ? 6000 : 3500 });
    this.items.update((l) => [{ id: ++this.seq, severity, title, detail, at: new Date(), read: false }, ...l].slice(0, 25));
  }

  success(title: string, detail?: string) { this.push('success', title, detail); }
  info(title: string, detail?: string) { this.push('info', title, detail); }
  warn(title: string, detail?: string) { this.push('warn', title, detail); }
  error(err: unknown, title = 'Action failed') { this.push('error', title, errorMessage(err)); }
  markAllRead() { this.items.update((l) => l.map((n) => ({ ...n, read: true }))); }
}
