export type Role = 'PlatformAdmin' | 'TenantAdmin' | 'TenantUser';

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  role: Role;
  tenantId: string | null;
  tenantCode: string | null;
  permissions: string[];
}

export interface Session {
  accessToken: string;
  expiresAt: string;
  user: UserProfile;
}

export interface Plan {
  id: string;
  code: string;
  name: string;
  description: string;
  monthlyPrice: number;
  maxUsers: number;
  maxProducts: number;
  features: string[];
  isActive: boolean;
  sortOrder: number;
}

export interface RegistrationRequest {
  organizationName: string;
  organizationType: string;
  businessEmail: string;
  phone: string;
  country: string;
  addressLine: string;
  city: string;
  postalCode: string;
  adminFirstName: string;
  adminLastName: string;
  adminEmail: string;
  adminPassword: string;
  planCode: string;
  acceptTerms: boolean;
}

export interface RegistrationStatus {
  id: string;
  organizationName: string;
  status: 'PendingEmailVerification' | 'UnderReview' | 'Approved' | 'Rejected' | 'Completed';
  planCode: string;
  rejectionReason?: string;
  tenantCode?: string;
  submittedAt: string;
  steps: { name: string; done: boolean }[];
}

export interface RegistrationRow {
  id: string;
  organizationName: string;
  organizationType: string;
  businessEmail: string;
  country: string;
  adminEmail: string;
  adminName: string;
  planCode: string;
  status: string;
  rejectionReason?: string;
  tenantCode?: string;
  submittedAt: string;
  decidedAt?: string;
}

export interface TenantRow {
  id: string;
  code: string;
  name: string;
  organizationType: string;
  country: string;
  adminEmail: string;
  status: 'Provisioning' | 'Active' | 'Suspended';
  planCode?: string;
  activatedAt?: string;
  suspensionReason?: string;
  createdAt: string;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface CountBy {
  [k: string]: string | number;
}

export interface PlatformDashboard {
  tenants: { status: string; count: number }[];
  registrations: { status: string; count: number }[];
  plans: { plan: string; count: number }[];
  registrationsPerMonth: { month: string; count: number }[];
}

export interface TenantSettings {
  id?: string;
  displayName: string;
  timeZone: string;
  locale: string;
  primaryColor: string;
  supportEmail: string;
  allowUserInvitations: boolean;
  currency: string;
}

export interface TenantInfo {
  id: string;
  code: string;
  name: string;
  organizationType: string;
  country: string;
  status: string;
  activatedAt?: string;
  configuration: TenantSettings;
  subscription: {
    planCode: string;
    planName: string;
    status: string;
    startedAt: string;
    maxUsers: number;
    maxProducts: number;
    features: string[];
    price: number;
  } | null;
}

export interface AuditEntry {
  id: string;
  tenantId: string;
  action: string;
  entityType: string;
  entityId?: string;
  actor?: string;
  details?: string;
  createdAt: string;
}

export interface TenantUserRow {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  isActive: boolean;
  lastLoginAt?: string;
  createdAt: string;
}

export interface Category {
  id: string;
  name: string;
  description: string;
  color: string;
}

export type ProductStatus = 'Draft' | 'Active' | 'Archived';

export interface Product {
  id: string;
  sku: string;
  name: string;
  description: string;
  categoryId: string;
  categoryName: string;
  categoryColor: string;
  price: number;
  stock: number;
  status: ProductStatus;
  ownerUserId: string;
  ownerName: string;
  hasImage: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface ProductInput {
  sku: string;
  name: string;
  description: string;
  categoryId: string;
  price: number;
  stock: number;
  status: ProductStatus;
}

export interface ProductSummary {
  total: number;
  maxProducts: number;
  planCode: string;
  inventoryValue: number;
  byStatus: { status: string; count: number }[];
  byCategory: { category: string; count: number }[];
  recent: Product[];
}

export interface WorkflowInstance {
  id: string;
  tenantId: string;
  definitionCode: string;
  definitionName: string;
  title: string;
  summary?: Record<string, string> | null;
  subjectType: string;
  subjectId: string;
  status: 'InProgress' | 'Approved' | 'Rejected';
  currentStage: string;
  assignedRole: string;
  startedBy?: string;
  createdAt: string;
  completedAt?: string;
  canAct: boolean;
  availableActions: string[];
  history?: { fromStage: string; toStage: string; action: string; actorName?: string; comment?: string; occurredAt: string }[] | null;
}

export interface WorkflowDefinition {
  id: string;
  code: string;
  name: string;
  description: string;
  version: number;
  stages: { name: string; order: number; assignedRole: string; isInitial: boolean; isTerminal: boolean; outcome?: string }[];
  transitions: { from: string; action: string; to: string }[];
}
