import { NavDirective } from '../../shared/nav.directive';
import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ConfirmationService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { ProductApi } from '../../core/api';
import { Product } from '../../core/models';
import { NotificationService } from '../../core/notification.service';
import { PageHeaderComponent } from '../../shared/page-header.component';
import { StatusTagComponent } from '../../shared/status-tag.component';

@Component({
  selector: 'app-product-detail',
  imports: [NavDirective, CurrencyPipe, DatePipe, ButtonModule, PageHeaderComponent, StatusTagComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (product(); as p) {
      <app-page-header [title]="p.name" [subtitle]="'SKU ' + p.sku">
        <p-button label="Back" icon="pi pi-arrow-left" severity="secondary" [text]="true" appNav="/products" />
        <p-button label="Edit" icon="pi pi-pencil" severity="secondary" [outlined]="true" [appNav]="['/products', p.id, 'edit']" />
        <p-button label="Delete" icon="pi pi-trash" severity="danger" [outlined]="true" (onClick)="remove(p)" />
      </app-page-header>

      <div class="grid lg:grid-cols-3 gap-4">
        <div class="card p-6 lg:col-span-2">
          <div class="flex items-center gap-3 mb-4"><app-status-tag [value]="p.status" />
            <span class="inline-flex items-center gap-1.5 text-sm"><span class="w-2 h-2 rounded-full" [style.background]="p.categoryColor"></span>{{ p.categoryName }}</span></div>
          <p class="whitespace-pre-line m-0">{{ p.description || 'No description provided.' }}</p>
          <dl class="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-8 mb-0">
            <div><dt class="muted text-xs">Price</dt><dd class="m-0 text-xl font-semibold">{{ p.price | currency: 'USD' }}</dd></div>
            <div><dt class="muted text-xs">In stock</dt><dd class="m-0 text-xl font-semibold">{{ p.stock }}</dd></div>
            <div><dt class="muted text-xs">Owner</dt><dd class="m-0 font-medium">{{ p.ownerName }}</dd></div>
            <div><dt class="muted text-xs">Created</dt><dd class="m-0">{{ p.createdAt | date: 'medium' }}</dd></div>
          </dl>
        </div>

        <div class="card p-6">
          <div class="font-semibold mb-3">Product image</div>
          @if (imageUrl()) { <img [src]="imageUrl()" [alt]="p.name" class="w-full rounded-xl object-cover aspect-square" /> }
          @else { <div class="aspect-square rounded-xl grid place-items-center bg-[var(--p-content-hover-background)] muted"><i class="pi pi-image text-4xl"></i></div> }
          <input #file type="file" accept="image/png,image/jpeg,image/webp" class="hidden" (change)="upload(p, file.files)" />
          <p-button class="block mt-4" styleClass="w-full" [label]="p.hasImage ? 'Replace image' : 'Upload image'" icon="pi pi-upload" severity="secondary" [outlined]="true" [loading]="uploading()" (onClick)="file.click()" />
          <div class="text-xs muted mt-2">PNG, JPEG or WebP up to 2 MB. Images are included in the Basic plan and above and stored in your tenant's private storage folder.</div>
        </div>
      </div>
    }
  `
})
export class ProductDetailComponent implements OnInit, OnDestroy {
  private readonly api = inject(ProductApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly notify = inject(NotificationService);
  private readonly confirm = inject(ConfirmationService);
  protected readonly product = signal<Product | null>(null);
  protected readonly imageUrl = signal<string | null>(null);
  protected readonly uploading = signal(false);

  async ngOnInit() {
    const id = this.route.snapshot.paramMap.get('id')!;
    try { const p = await firstValueFrom(this.api.get(id)); this.product.set(p); if (p.hasImage) await this.loadImage(id); }
    catch (e) { this.notify.error(e, 'Product not found'); void this.router.navigate(['/products']); }
  }

  ngOnDestroy() { const u = this.imageUrl(); if (u) URL.revokeObjectURL(u); }

  private async loadImage(id: string) {
    try { const blob = await firstValueFrom(this.api.image(id)); this.imageUrl.set(URL.createObjectURL(blob)); } catch { /* no image */ }
  }

  protected async upload(p: Product, files: FileList | null) {
    const f = files?.[0]; if (!f) return;
    this.uploading.set(true);
    try { await firstValueFrom(this.api.uploadImage(p.id, f)); this.notify.success('Image uploaded'); this.product.set({ ...p, hasImage: true }); await this.loadImage(p.id); }
    catch (e) { this.notify.error(e, 'Upload failed'); } finally { this.uploading.set(false); }
  }

  protected remove(p: Product) {
    this.confirm.confirm({
      header: 'Delete product', icon: 'pi pi-trash', acceptLabel: 'Delete', acceptButtonStyleClass: 'p-button-danger', message: `Delete "${p.name}"? This cannot be undone.`,
      accept: async () => { try { await firstValueFrom(this.api.delete(p.id)); this.notify.success('Product deleted'); await this.router.navigate(['/products']); } catch (e) { this.notify.error(e); } }
    });
  }
}


