import { HttpErrorResponse } from '@angular/common/http';
import { errorMessage } from './notification.service';

describe('errorMessage', () => {
  it('reads validation problem details', () => {
    const e = new HttpErrorResponse({ status: 400, error: { title: 'Validation', errors: { Sku: ['SKU is required.'], Name: ['Name is required.'] } } });
    expect(errorMessage(e)).toBe('SKU is required. Name is required.');
  });
  it('prefers detail over title', () => {
    expect(errorMessage(new HttpErrorResponse({ status: 422, error: { title: 'Rule', detail: 'Plan limit reached.' } }))).toBe('Plan limit reached.');
  });
  it('explains network failures', () => {
    expect(errorMessage(new HttpErrorResponse({ status: 0 }))).toContain('Cannot reach the server');
  });
});
