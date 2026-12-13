import { NavDirective } from '../../shared/nav.directive';
import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { InputNumberModule } from 'primeng/inputnumber';
import { SelectModule } from 'primeng/select';
import { TextareaModule } from 'primeng/textarea';
import { DialogModule } from 'primeng/dialog';
import { ProductApi } from '../../core/api';
import { Category } from '../../core/models';
import { NotificationService } from '../../core/notification.service';
import { PageHeaderComponent } from '../../shared/page-header.component';

@Component({
  selector: 'app-product-form',
  imports: [NavDirective, ReactiveFormsModule, FormsModule, ButtonModule, InputTextModule, InputNumberModule, SelectModule, TextareaModule, DialogModule, PageHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header [title]="id ? 'Edit product' : 'New product'" [subtitle]="id ? 'Update product information' : 'Add a product to your catalog'" />
    <form class="card p-6 max-w-3xl grid sm:grid-cols-2 gap-5" [formGroup]="form" (ngSubmit)="save()" novalidate>
      <div class="flex flex-col gap-1.5"><label for="sku" class="text-sm font-medium">SKU</label><input pInputText id="sku" formControlName="sku" placeholder="e.g. ANV-001" />
        @if (err('sku')) { <small class="text-red-500">Required. Letters, digits, '.', '_' or '-'.</small> }</div>
      <div class="flex flex-col gap-1.5"><label for="name" class="text-sm font-medium">Name</label><input pInputText id="name" formControlName="name" />
        @if (err('name')) { <small class="text-red-500">Required (max 200 characters).</small> }</div>
      <div class="flex flex-col gap-1.5"><label for="cat" class="text-sm font-medium">Category</label>
        <div class="flex gap-2"><p-select inputId="cat" class="flex-1" formControlName="categoryId" [options]="categories()" optionLabel="name" optionValue="id" placeholder="Select category" styleClass="w-full" />
          <p-button icon="pi pi-plus" severity="secondary" [outlined]="true" (onClick)="catOpen.set(true)" ariaLabel="New category" /></div>
        @if (err('categoryId')) { <small class="text-red-500">Choose a category.</small> }</div>
      <div class="flex flex-col gap-1.5"><label for="status" class="text-sm font-medium">Status</label><p-select inputId="status" formControlName="status" [options]="statuses" styleClass="w-full" /></div>
      <div class="flex flex-col gap-1.5"><label for="price" class="text-sm font-medium">Price (USD)</label><p-inputnumber inputId="price" formControlName="price" mode="currency" currency="USD" [min]="0" styleClass="w-full" /></div>
      <div class="flex flex-col gap-1.5"><label for="stock" class="text-sm font-medium">Stock</label><p-inputnumber inputId="stock" formControlName="stock" [min]="0" styleClass="w-full" /></div>
      <div class="sm:col-span-2 flex flex-col gap-1.5"><label for="desc" class="text-sm font-medium">Description</label><textarea pTextarea id="desc" rows="4" formControlName="description" class="w-full"></textarea></div>
      <div class="sm:col-span-2 flex justify-end gap-2">
        <p-button label="Cancel" severity="secondary" [text]="true" [appNav]="id ? ['/products', id] : ['/products']" />
        <p-button type="submit" [label]="id ? 'Save changes' : 'Create product'" icon="pi pi-check" [loading]="saving()" />
      </div>
    </form>

    <p-dialog [visible]="catOpen()" (visibleChange)="catOpen.set($event)" [modal]="true" header="New category" [style]="{ width: '24rem', maxWidth: '95vw' }">
      <div class="flex flex-col gap-3">
        <input pInputText placeholder="Category name" aria-label="Category name" [ngModel]="catName()" (ngModelChange)="catName.set($event)" />
        <div class="flex items-center gap-2"><input type="color" [ngModel]="catColor()" (ngModelChange)="catColor.set($event)" aria-label="Category color" class="w-10 h-9 border-0 bg-transparent" /><span class="text-sm muted">Color</span></div>
      </div>
      <ng-template #footer><p-button label="Cancel" severity="secondary" [text]="true" (onClick)="catOpen.set(false)" /><p-button label="Add" icon="pi pi-check" [disabled]="!catName().trim()" (onClick)="addCategory()" /></ng-template>
    </p-dialog>
  `
})
export class ProductFormComponent implements OnInit {
  private readonly api = inject(ProductApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly notify = inject(NotificationService);
  private readonly fb = inject(FormBuilder).nonNullable;

  protected id = this.route.snapshot.paramMap.get('id');
  protected readonly statuses = ['Draft', 'Active', 'Archived'];
  protected readonly categories = signal<Category[]>([]);
  protected readonly saving = signal(false);
  protected readonly catOpen = signal(false);
  protected readonly catName = signal('');
  protected readonly catColor = signal('#6366f1');
  protected readonly form = this.fb.group({
    sku: ['', [Validators.required, Validators.maxLength(50), Validators.pattern(/^[A-Za-z0-9._-]+$/)]],
    name: ['', [Validators.required, Validators.maxLength(200)]], description: [''], categoryId: ['', Validators.required],
    price: [0, [Validators.required, Validators.min(0)]], stock: [0, [Validators.required, Validators.min(0)]], status: ['Draft' as string, Validators.required]
  });

  protected err(name: keyof typeof this.form.controls) { const c = this.form.controls[name]; return c.touched && c.invalid; }

  async ngOnInit() {
    try {
      this.categories.set(await firstValueFrom(this.api.categories()));
      if (this.id) { const p = await firstValueFrom(this.api.get(this.id)); this.form.reset({ sku: p.sku, name: p.name, description: p.description, categoryId: p.categoryId, price: p.price, stock: p.stock, status: p.status }); }
    } catch (e) { this.notify.error(e); }
  }

  protected async addCategory() {
    try {
      const c = await firstValueFrom(this.api.addCategory({ name: this.catName().trim(), description: '', color: this.catColor() }));
      this.categories.update((l) => [...l, c].sort((a, b) => a.name.localeCompare(b.name)));
      this.form.controls.categoryId.setValue(c.id); this.catOpen.set(false); this.catName.set('');
    } catch (e) { this.notify.error(e); }
  }

  protected async save() {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    this.saving.set(true);
    try {
      const v = this.form.getRawValue() as never;
      const p = this.id ? await firstValueFrom(this.api.update(this.id, v)) : await firstValueFrom(this.api.create(v));
      this.notify.success(this.id ? 'Product updated' : 'Product created', p.name);
      await this.router.navigate(['/products', p.id]);
    } catch (e) { this.notify.error(e); } finally { this.saving.set(false); }
  }
}


