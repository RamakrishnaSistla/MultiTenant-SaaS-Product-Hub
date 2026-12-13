import { TestBed } from '@angular/core/testing';
import { ComponentFixture } from '@angular/core/testing';
import { StatusTagComponent } from './status-tag.component';
import { KpiCardComponent } from './kpi-card.component';

describe('shared components', () => {
  it('status tag maps workflow statuses to friendly labels', async () => {
    const f: ComponentFixture<StatusTagComponent> = TestBed.createComponent(StatusTagComponent);
    f.componentRef.setInput('value', 'UnderReview');
    await f.whenStable();
    expect(f.nativeElement.textContent).toContain('Under review');
  });

  it('kpi card renders label and value', async () => {
    const f = TestBed.createComponent(KpiCardComponent);
    f.componentRef.setInput('label', 'Products');
    f.componentRef.setInput('value', 42);
    await f.whenStable();
    expect(f.nativeElement.textContent).toContain('Products');
    expect(f.nativeElement.textContent).toContain('42');
  });
});
