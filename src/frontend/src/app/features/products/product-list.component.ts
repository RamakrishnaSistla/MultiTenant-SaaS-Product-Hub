import { NavDirective } from '../../shared/nav.directive';
import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CurrencyPipe } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { Subject, debounceTime, firstValueFrom } from 'rxjs';
import { ConfirmationService } from 'primeng/api';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { SelectModule } from 'primeng/select';
import { TooltipModule } from 'primeng/tooltip';
import { ProductApi } from '../../core/api';
import { AuthService } from '../../core/auth.service';
import { Category, Product } from '../../core/models';
import { NotificationService } from '../../core/notification.service';
import { EmptyStateComponent } from '../../shared/empty-state.component';
import { PageHeaderComponent } from '../../shared/page-header.component';
import { StatusTagComponent } from '../../shared/status-tag.component';

@Component({
  selector: 'app-product-list',
  imports: [NavDirective, FormsModule, RouterLink, CurrencyPipe, TableModule, ButtonModule, InputTextModule, IconFieldModule, InputIconModule, SelectModule, TooltipModule, PageHeaderComponent, StatusTagComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header title="Products" subtitle="Everything your tenant sells or manages">
      <p-button label="Add product" icon="pi pi-plus" appNav="/products/new" />
    </app-page-header>

    <div class="card p-4">
      <div class="flex flex-wrap gap-3 mb-4">
        <p-iconfield class="flex-1 min-w-56"><p-inputicon class="pi pi-search" />
          <input pInputText class="w-full" placeholder="Search by name, SKU or description" aria-label="Search products" [ngModel]="q()" (ngModelChange)="q.set($event); search$.next()" /></p-iconfield>
        <p-select [options]="categories()" optionLabel="name" optionValue="id" [ngModel]="categoryId()" (ngModelChange)="categoryId.set($event ?? ''); reload()" placeholder="All categories" [showClear]="true" ariaLabel="Category filter" styleClass="min-w-44" />
        <p-select [options]="statuses" [ngModel]="status()" (ngModelChange)="status.set($event ?? ''); reload()" placeholder="All statuses" [showClear]="true" ariaLabel="Status filter" styleClass="min-w-40" />
      </div>

      <p-table [value]="rows()" [lazy]="true" (onLazyLoad)="onLazy($event)" [paginator]="true" [rows]="pageSize" [totalRecords]="total()" [loading]="loading()"
               [rowsPerPageOptions]="[10, 20, 50]" [customSort]="true" (sortFunction)="noop()" size="small" styleClass="text-sm" [rowHover]="true">
        <ng-template #header>
          <tr><th pSortableColumn="name">Product <p-sortIcon field="name" /></th><th>Category</th><th pSortableColumn="price" class="text-right">Price <p-sortIcon field="price" /></th><th class="text-right">Stock</th><th>Status</th><th>Owner</th><th class="w-32"></th></tr>
        </ng-template>
        <ng-template #body let-p>
          <tr>
            <td><a [routerLink]="['/products', p.id]" class="font-medium no-underline text-primary">{{ p.name }}</a><div class="text-xs muted font-mono">{{ p.sku }}</div></td>
            <td><span class="inline-flex items-center gap-1.5"><span class="w-2 h-2 rounded-full" [style.background]="p.categoryColor"></span>{{ p.categoryName }}</span></td>
            <td class="text-right">{{ p.price | currency: 'USD' }}</td><td class="text-right">{{ p.stock }}</td>
            <td><app-status-tag [value]="p.status" /></td><td>{{ p.ownerName }}</td>
            <td class="text-right">
              <p-button icon="pi pi-eye" [text]="true" severity="secondary" [appNav]="['/products', p.id]" ariaLabel="View product" pTooltip="View" />
              <p-button icon="pi pi-pencil" [text]="true" severity="secondary" [appNav]="['/products', p.id, 'edit']" ariaLabel="Edit product" pTooltip="Edit" />
              <p-button icon="pi pi-trash" [text]="true" severity="danger" (onClick)="remove(p)" ariaLabel="Delete product" pTooltip="Delete" />
            </td>
          </tr>
        </ng-template>
        <ng-template #emptymessage><tr><td colspan="7"><app-empty-state icon="pi pi-box" title="No products found" message="Try different filters, or add your first product."><p-button label="Add product" icon="pi pi-plus" appNav="/products/new" /></app-empty-state></td></tr></ng-template>
      </p-table>
    </div>
  `
})
export class ProductListComponent implements OnInit {
  private readonly api = inject(ProductApi);
  private readonly notify = inject(NotificationService);
  private readonly confirm = inject(ConfirmationService);
  protected readonly auth = inject(AuthService);

  protected readonly statuses = ['Draft', 'Active', 'Archived'];
  protected readonly categories = signal<Category[]>([]);
  protected readonly rows = signal<Product[]>([]);
  protected readonly total = signal(0);
  protected readonly loading = signal(false);
  protected readonly q = signal('');
  protected readonly categoryId = signal('');
  protected readonly status = signal('');
  protected pageSize = 10;
  private first = 0;
  private sort = '';
  protected readonly search$ = new Subject<void>();

  constructor() { this.search$.pipe(debounceTime(300)).subscribe(() => this.reload()); }

  async ngOnInit() { try { this.categories.set(await firstValueFrom(this.api.categories())); } catch (e) { this.notify.error(e); } }

  protected noop() { /* sorting is done server-side */ }

  protected onLazy(e: { first?: number | null; rows?: number | null; sortField?: string | string[] | null; sortOrder?: number | null }) {
    this.first = e.first ?? 0; this.pageSize = e.rows ?? this.pageSize;
    const field = Array.isArray(e.sortField) ? e.sortField[0] : e.sortField;
    this.sort = field ? (e.sortOrder === -1 ? '-' : '') + field : '';
    void this.fetch();
  }

  protected reload() { this.first = 0; void this.fetch(); }

  private async fetch() {
    this.loading.set(true);
    try {
      const r = await firstValueFrom(this.api.list({ q: this.q(), categoryId: this.categoryId(), status: this.status(), sort: this.sort, page: Math.floor(this.first / this.pageSize) + 1, pageSize: this.pageSize }));
      this.rows.set(r.items); this.total.set(r.total);
    } catch (e) { this.notify.error(e, 'Could not load products'); } finally { this.loading.set(false); }
  }

  protected remove(p: Product) {
    this.confirm.confirm({
      header: 'Delete product', icon: 'pi pi-trash', acceptLabel: 'Delete', acceptButtonStyleClass: 'p-button-danger', message: `Delete "${p.name}"? This cannot be undone.`,
      accept: async () => { try { await firstValueFrom(this.api.delete(p.id)); this.notify.success('Product deleted', p.name); await this.fetch(); } catch (e) { this.notify.error(e); } }
    });
  }
}

