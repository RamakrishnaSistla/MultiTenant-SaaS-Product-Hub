// Builds docs/ProductHub-Technical-Flow.docx (needs: npm i docx). Run from docs/technical-flow: node build-doc.js
const fs = require('fs');
const path = require('path');
const {
  Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, WidthType, AlignmentType,
  ImageRun, ShadingType, BorderStyle, TableOfContents, Footer, Header, PageNumber, PageBreak, LevelFormat
} = require('docx');

const DIAG = path.join(__dirname, 'diagrams');
const SHOTS = path.join(__dirname, '..', 'demo');
const OUT = path.join(__dirname, '..', 'ProductHub-Technical-Flow.docx');
const BRAND = '3730A3';
const CONTENT_PX = 640; // usable page width in pixels at 96 dpi (A4, 0.9" margins)

// ---------- inline formatting: `code` and **bold** ----------
function runs(text, base = {}) {
  const out = [];
  const re = /(`[^`]+`|\*\*[^*]+\*\*)/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(new TextRun({ text: text.slice(last, m.index), ...base }));
    const t = m[0];
    if (t.startsWith('`')) out.push(new TextRun({ text: t.slice(1, -1), font: 'Consolas', size: 18, color: '7C2D12', ...base }));
    else out.push(new TextRun({ text: t.slice(2, -2), bold: true, ...base }));
    last = m.index + t.length;
  }
  if (last < text.length) out.push(new TextRun({ text: text.slice(last), ...base }));
  return out;
}

const body = [];
const H1 = (t) => body.push(new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: true, children: [new TextRun(t)] }));
const H2 = (t) => body.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun(t)] }));
const H3 = (t) => body.push(new Paragraph({ heading: HeadingLevel.HEADING_3, children: [new TextRun(t)] }));
const P = (t) => body.push(new Paragraph({ spacing: { after: 120 }, children: runs(t) }));
const B = (items, level = 0) => items.forEach((t) => body.push(new Paragraph({ numbering: { reference: 'bullets', level }, spacing: { after: 60 }, children: runs(t) })));
const N = (items) => {
  const ref = `num${body.length}`;
  numberingConfigs.push({ reference: ref, levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.START, style: { paragraph: { indent: { left: 400, hanging: 300 } } } }] });
  items.forEach((t) => body.push(new Paragraph({ numbering: { reference: ref, level: 0 }, spacing: { after: 60 }, children: runs(t) })));
};
const NOTE = (t, kind = 'note') => body.push(new Paragraph({
  spacing: { before: 120, after: 160 },
  shading: { type: ShadingType.CLEAR, fill: kind === 'warn' ? 'FEF3C7' : 'EEF2FF' },
  border: { left: { style: BorderStyle.SINGLE, size: 18, color: kind === 'warn' ? 'D97706' : '6366F1', space: 6 } },
  children: [new TextRun({ text: kind === 'warn' ? 'Caution: ' : 'Note: ', bold: true }), ...runs(t)]
}));
const CODE = (text) => text.split('\n').forEach((line, i, arr) => body.push(new Paragraph({
  shading: { type: ShadingType.CLEAR, fill: 'F3F4F6' },
  spacing: { before: i === 0 ? 80 : 0, after: i === arr.length - 1 ? 160 : 0 },
  children: [new TextRun({ text: line || ' ', font: 'Consolas', size: 17 })]
})));
const numberingConfigs = [];

function TABLE(headers, rows, widths) {
  const total = widths.reduce((a, b) => a + b, 0);
  const mk = (cells, header) => new TableRow({
    tableHeader: header,
    cantSplit: true,
    children: cells.map((c, i) => {
      return new TableCell({
        width: { size: Math.round((widths[i] / total) * 100), type: WidthType.PERCENTAGE },
        shading: header ? { type: ShadingType.CLEAR, fill: 'E0E7FF' } : undefined,
        margins: { top: 50, bottom: 50, left: 80, right: 80 },
        children: String(c).split('\n').map((l) => new Paragraph({ children: runs(l, header ? { bold: true, size: 18 } : { size: 18 }) }))
      });
    })
  });
  body.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [mk(headers, true), ...rows.map((r) => mk(r, false))] }));
  body.push(new Paragraph({ spacing: { after: 120 }, children: [] }));
}

function pngSize(file) {
  const b = fs.readFileSync(file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}
let figNo = 0;
function IMG(file, caption, { maxH = 860, scale = 2 } = {}) {
  const { w, h } = pngSize(file);
  let width = Math.min(CONTENT_PX, w / scale);
  let height = (h / w) * width;
  if (height > maxH) { height = maxH; width = (w / h) * height; }
  body.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 120 }, children: [new ImageRun({ type: 'png', data: fs.readFileSync(file), transformation: { width: Math.round(width), height: Math.round(height) } })] }));
  figNo++;
  body.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 200 }, children: [new TextRun({ text: `Figure ${figNo}. ${caption}`, italics: true, size: 18, color: '4B5563' })] }));
}
const D = (name, caption, opts) => IMG(path.join(DIAG, `${name}.png`), caption, opts);
const S = (name, caption) => IMG(path.join(SHOTS, `${name}.png`), caption, { scale: 1, maxH: 400 });

// ======================================================================================
// TITLE
// ======================================================================================
const title = [
  new Paragraph({ spacing: { before: 2400 }, children: [new TextRun({ text: 'MultiTenant SaaS Product Hub', bold: true, size: 56, color: BRAND })] }),
  new Paragraph({ spacing: { after: 300 }, children: [new TextRun({ text: 'End-to-end technical flow', size: 40, color: '1F2937' })] }),
  new Paragraph({ spacing: { after: 120 }, children: [new TextRun({ text: 'How a click in the Angular frontend travels through the gateway, the ASP.NET Core services, the database and the message bus, and what each component does along the way.', size: 24, color: '4B5563' })] }),
  new Paragraph({ spacing: { before: 1200 }, children: [new TextRun({ text: 'Audience: ', bold: true }), new TextRun('developers, architects and operators of the prototype')] }),
  new Paragraph({ children: [new TextRun({ text: 'Source of truth: ', bold: true }), new TextRun('the code in this repository (src/frontend, src/backend, infra). File and class names are given so every statement can be checked.')] }),
  new Paragraph({ children: [new TextRun({ text: 'Generated: ', bold: true }), new TextRun(new Date().toISOString().slice(0, 10) + ' by docs/technical-flow/build-doc.js')] }),
  new Paragraph({ children: [new PageBreak()] }),
  new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun('Contents')] }),
  new TableOfContents('Contents', { hyperlink: true, headingStyleRange: '1-2' }),
  new Paragraph({ spacing: { before: 200 }, children: [new TextRun({ text: 'If the table of contents is empty, right-click it in Word and choose Update Field.', italics: true, size: 18, color: '6B7280' })] })
];

// ======================================================================================
// 1. INTRODUCTION
// ======================================================================================
H1('1. Introduction');
P('This document follows every significant user action from the browser to persistent storage and back, naming the code that runs at each step. It covers the synchronous path (HTTP calls), the asynchronous path (integration events through the transactional outbox and the message bus) and the infrastructure that carries both in local development and in Azure.');
H2('1.1 How to read this document');
B([
  '**Chapters 2â€“7** explain the building blocks once: components, the Angular client, the request pipeline inside every service, authentication and tenant resolution, data access and isolation, and messaging.',
  '**Chapter 8** walks through each business flow step by step. Each flow has a numbered table: where the step runs, what happens, and which data is read or written.',
  '**Chapters 9â€“12** cover the database, the Azure runtime, error handling, observability and configuration.',
  'The appendices list every endpoint and show the UI screens referenced in the flows.'
]);
H2('1.2 Notation');
TABLE(['Term', 'Meaning'], [
  ['SPA', 'The Angular 21 single-page application in `src/frontend`.'],
  ['Service', 'One of the four ASP.NET Core APIs: Identity, Tenant, Product, Workflow (`src/backend/Services`).'],
  ['BuildingBlocks', 'Shared library used by all services (`src/backend/BuildingBlocks`): tenancy, persistence, messaging, security and web defaults.'],
  ['Caller', 'The authenticated principal of the current HTTP request, exposed as `ITenantContext`.'],
  ['Platform scope', 'Rows with `TenantId = Guid.Empty` (00000000-â€¦): platform-level data such as registration workflows and anonymous audit entries.'],
  ['Event', 'An integration event record (for example `TenantActivated`) wrapped in an `EventEnvelope`.'],
  ['--)', 'In sequence diagrams, a dashed arrow is an asynchronous event; a solid arrow is a synchronous call.']
], [22, 78]);

// ======================================================================================
// 2. SYSTEM OVERVIEW
// ======================================================================================
H1('2. System overview');
D('01-architecture', 'Logical components and the two communication paths (HTTP and events).');
H2('2.1 Components');
TABLE(['Component', 'Technology', 'Local address', 'Owns', 'Main responsibilities'], [
  ['Angular SPA', 'Angular 21, PrimeNG 21, Tailwind 4, Signals, RxJS', 'http://localhost:4200', 'Browser state (session, theme)', 'UI, routing and guards, calling APIs, attaching the bearer token'],
  ['Identity service', 'ASP.NET Core 10 minimal API', 'http://localhost:5101', 'schema `identity`', 'Sign-in, JWT issuing (dev), tenant membership, users, roles, permissions'],
  ['Tenant service', 'ASP.NET Core 10', 'http://localhost:5102', 'schema `tenant`', 'Registration, email verification, provisioning, tenant lifecycle, plans, subscriptions, settings, platform dashboard and audit'],
  ['Product service', 'ASP.NET Core 10', 'http://localhost:5103', 'schema `product` + file storage', 'Product and category CRUD, search, images, plan limits'],
  ['Workflow service', 'ASP.NET Core 10', 'http://localhost:5104', 'schema `workflow`', 'Workflow definitions, instances, approval inbox, history'],
  ['Database', 'Azure SQL / SQL Server / LocalDB / SQLite', '(per configuration)', 'â€“', 'One database, one schema per service'],
  ['Message bus', 'Azure Service Bus topic `events` (HTTP transport locally)', 'â€“', 'â€“', 'Delivers integration events between services'],
  ['Gateway', 'Angular dev proxy, nginx (compose) or Azure API Management', ':4200 / :8080 / APIM URL', 'â€“', 'Single origin for the SPA; routes `/api/<service>` to the right backend']
], [14, 18, 15, 15, 38]);
H2('2.2 Two communication paths');
P('**Synchronous (HTTP/JSON).** The SPA calls exactly one service per request through the gateway. Services never call each other synchronously during business operations. The only service-to-service HTTP call is the membership lookup in Entra ID mode (section 5.3).');
P('**Asynchronous (events).** When a change in one service matters to another, the publishing service writes an event into its own outbox table in the same database transaction as the change. A background dispatcher later sends it through the bus. Each consumer processes it exactly once (inbox table) and may publish further events. Onboarding a tenant, for example, is a chain of five events across three services (section 8.6).');
H2('2.3 How requests are routed in each environment');
TABLE(['Environment', 'SPA served by', 'SPA â†’ API route', 'Service â†’ service events', 'Database'], [
  ['Local `dotnet run` (`scripts/start-local.ps1`)', '`ng serve` on :4200', '`proxy.conf.json`: `/api/identity` â†’ :5101, `/api/tenant` â†’ :5102, `/api/products` â†’ :5103, `/api/workflow` â†’ :5104', '`Messaging:Provider = Http`: POST `/internal/events` on every other service (subscriber list in each `appsettings.json`)', 'SQLite file per service (`.data/*.db`) or LocalDB'],
  ['docker compose', 'nginx container on :8080', '`src/frontend/nginx.conf` reverse-proxies `/api/*` to the service containers', 'Service Bus emulator, topic `events`', 'SQL Server 2022 container'],
  ['Azure', 'Static Web Apps', '`config.json.apiBaseUrl` = APIM gateway URL; APIM policy routes by path to the Container Apps', 'Azure Service Bus Standard (managed identity)', 'Azure SQL serverless (managed identity)'],
  ['Automated tests', 'â€“', '`WebApplicationFactory` in-process', '`InProcess` broker (`InProcessBroker`)', 'SQLite temp file per test class']
], [16, 14, 28, 24, 18]);

// ======================================================================================
// 3. FRONTEND
// ======================================================================================
H1('3. Angular frontend internals');
H2('3.1 Bootstrap sequence');
N([
  '`main.ts` calls `bootstrapApplication(App, appConfig)`.',
  '`app.config.ts` registers the router (lazy routes, component input binding, anchor scrolling), `HttpClient` with `authInterceptor`, PrimeNG with the custom `HubPreset` theme (Aura + indigo, dark mode selector `.app-dark`), and the PrimeNG `MessageService` and `ConfirmationService`.',
  '`provideAppInitializer` runs `ConfigService.load()` **before the first route renders**: `GET /config.json`. In Azure this file is written by the CD pipeline and contains `apiBaseUrl` (the APIM URL). Locally it contains an empty base, so calls go to the same origin and the dev proxy forwards them.',
  '`AuthService` restores the session from `sessionStorage[\'ph.session\']` and discards it if `expiresAt` is in the past.',
  '`ThemeService` reads `localStorage[\'ph.theme\']` (or the OS preference) and toggles the `app-dark` class on `<html>`.',
  'The router resolves the URL. Every feature component is lazy-loaded with `loadComponent`, so only the code for the current screen is downloaded.'
]);
H2('3.2 Routes, guards and the APIs each screen calls');
TABLE(['Route', 'Component', 'Guard / roles', 'API calls on load'], [
  ['`/`', 'LandingComponent', 'public', 'GET `/api/tenant/plans`'],
  ['`/login`', 'LoginComponent', '`guestGuard` (signed-in users go to their home)', 'GET `/api/identity/auth/config`'],
  ['`/register`', 'RegisterComponent (4-step wizard)', 'public', 'GET `/api/tenant/plans`'],
  ['`/register/verify`', 'VerifyEmailComponent', 'public', 'POST `/api/tenant/registrations/verify`'],
  ['`/register/status`', 'RegistrationStatusComponent', 'public', 'GET `/api/tenant/registrations/{id}/status` (polls every 5 s)'],
  ['`/platform/dashboard`', 'PlatformDashboardComponent', '`authGuard` + `roleGuard` PlatformAdmin', 'GET tenant `/admin/dashboard`, `/admin/tenants`, `/admin/registrations`; identity `/admin/usage`; products `/admin/usage`'],
  ['`/platform/approvals`', 'ApprovalsComponent', 'PlatformAdmin', 'GET `/api/tenant/admin/registrations`, GET `/api/workflow/instances`'],
  ['`/platform/tenants`', 'PlatformTenantsComponent', 'PlatformAdmin', 'GET `/api/tenant/admin/tenants` + usage counts'],
  ['`/platform/plans`', 'PlansComponent', 'PlatformAdmin', 'GET `/api/tenant/admin/plans`'],
  ['`/platform/audit`', 'PlatformAuditComponent', 'PlatformAdmin', 'GET `/api/tenant/admin/audit?page=`'],
  ['`/tenant/dashboard`', 'TenantDashboardComponent', 'TenantAdmin', 'GET tenant `/me`, products `/summary`, identity `/users`, workflow `/stats`'],
  ['`/tenant/users`', 'TenantUsersComponent', 'TenantAdmin', 'GET `/api/identity/users`, GET `/api/identity/roles`'],
  ['`/tenant/subscription`', 'SubscriptionComponent', 'TenantAdmin', 'GET tenant `/me`, `/plans`, `/me/subscription/history`; products `/summary`; identity `/users`'],
  ['`/tenant/settings`', 'TenantSettingsComponent', 'TenantAdmin', 'GET `/api/tenant/me`'],
  ['`/tenant/audit`', 'TenantAuditComponent', 'TenantAdmin', 'GET `/api/tenant/me/audit?page=`'],
  ['`/products`', 'ProductListComponent', 'TenantAdmin, TenantUser', 'GET `/api/products/categories`, GET `/api/products?â€¦` (server paging)'],
  ['`/products/new`, `/products/:id/edit`', 'ProductFormComponent', 'TenantAdmin, TenantUser', 'GET `/categories`; on edit GET `/api/products/{id}`'],
  ['`/products/:id`', 'ProductDetailComponent', 'TenantAdmin, TenantUser', 'GET `/api/products/{id}`, GET `/api/products/{id}/image` (blob)'],
  ['`/workflow/inbox`', 'WorkflowInboxComponent', 'PlatformAdmin, TenantAdmin', 'GET `/api/workflow/instances/inbox` or `/instances`']
], [20, 22, 22, 36]);
NOTE('Guards only improve the user experience. Every rule they express is enforced again by the backend authorization policies (section 4), so bypassing a guard in the browser gains nothing.');
H2('3.3 The application shell');
B([
  '`ShellComponent` (all signed-in pages) renders the collapsible sidebar, filtered by the caller\'s role; breadcrumbs built from `route.data.breadcrumb`; the **tenant context indicator** (tenant code from the token, or "Platform"); the theme toggle; the notification bell; and the profile menu.',
  'Every 30 s the shell calls `GET /api/workflow/stats` and shows `pendingForMe` as the badge on "Approvals" and "Workflow inbox".',
  '`PublicLayoutComponent` wraps the landing, login and registration pages.'
]);
H2('3.4 API clients, interceptor and error handling');
P('`core/api.ts` contains one injectable client per service (`IdentityApi`, `TenantApi`, `ProductApi`, `WorkflowApi`). Each builds URLs as `${ConfigService.apiBase}/api/<service>/â€¦` and returns typed observables (`core/models.ts`). Components convert them to promises with `firstValueFrom` and keep screen state in Angular **signals**; derived values use `computed`.');
P('`authInterceptor` (`core/http.ts`) runs for every request:');
B([
  'If the URL starts with `${apiBase}/api/` and the request has no Authorization header, it adds `Authorization: Bearer <token>` from `AuthService.token()`. Requests to other origins and to `/config.json` never receive the token.',
  'It **never adds a tenant id**. The tenant is derived on the server from the token (section 5).',
  'On a 401 response from the API (except the login call itself) it calls `AuthService.logout()`, which clears the session and navigates to `/login`.'
]);
P('Errors are turned into readable messages by `errorMessage()` (`core/notification.service.ts`). It reads the RFC 7807 problem-details body returned by every service: validation `errors` are joined, otherwise `detail`, then `title`. Status 0 means "Cannot reach the server". `NotificationService` shows a PrimeNG toast and keeps the last 25 notifications for the bell.');
H2('3.5 Client-side polling and timing');
TABLE(['Where', 'Interval', 'Why'], [
  ['Shell badge', '30 s', 'Count of workflow items waiting for the caller\'s role'],
  ['Registration status page', '5 s until Completed or Rejected', 'Shows progress through review and provisioning'],
  ['Approvals page after a decision', '1.5 s until every decided registration is final', 'The decision is applied asynchronously through several events (section 8.6)'],
  ['Product search box', '300 ms debounce', 'Avoids one request per keystroke']
], [30, 30, 40]);

// ======================================================================================
// 4. REQUEST PIPELINE
// ======================================================================================
H1('4. Inside a backend service: the request pipeline');
P('All four services share the same pipeline, registered by `AddProductHubDefaults` and `UseProductHubDefaults` in `BuildingBlocks/Web/Web.cs`. The table follows one authenticated request, for example `POST /api/products`.');
TABLE(['#', 'Stage', 'Code', 'What happens', 'Outcome on failure'], [
  ['1', 'Kestrel / routing', 'ASP.NET Core', 'Request matched to a minimal-API endpoint in `Api/Endpoints.cs`', '404'],
  ['2', 'Exception handler', '`UseExceptionHandler` + `ApiExceptionHandler`', 'Wraps everything below; maps exceptions to problem details (chapter 11)', 'â€“'],
  ['3', 'CORS', '`UseCors` (origins from `Cors:Origins`)', 'Only needed when the SPA and API have different origins (Azure: handled by APIM)', 'Browser blocks the response'],
  ['4', 'Authentication', '`UseAuthentication` + JwtBearer (`Security/Security.cs`)', 'Validates signature, issuer, audience and lifetime (30 s clock skew); builds `HttpContext.User` with claims `sub`, `email`, `name`, `role`, `tenant_id`, `tenant_code`, `permission`', '401 (if the endpoint requires auth)'],
  ['5', 'Claims transformation (Entra mode only)', '`MembershipClaimsTransformation`', 'Maps the Entra `oid` to a ProductHub membership and adds tenant, role and permission claims (section 5.3)', '403 later (no tenant claim)'],
  ['6', 'Authorization', '`UseAuthorization` + policies', '`PlatformAdmin`: role PlatformAdmin. `TenantMember`: claim `tenant_id` and role TenantAdmin or TenantUser. `TenantAdmin`: claim `tenant_id` and role TenantAdmin', '401 / 403'],
  ['7', 'Tenant context', '`TenantContextMiddleware` â†’ scoped `TenantContext`', 'Copies TenantId, UserId, UserName, Email, Role, IsPlatformAdmin and the permission set from the claims. This is the only source of tenant identity for the rest of the request', 'â€“'],
  ['8', 'Endpoint filters', '`WithValidation<T>`, `RequirePermission`, `RequireActiveTenant` (Product)', 'FluentValidation of the body; permission check against `permission` claims; Product only: the caller\'s tenant must exist and be Active in the local `TenantProjection`', '400 validation problem / 403'],
  ['9', 'Handler', 'Lambda in `Api/Endpoints.cs`', 'Business rules (limits, uniqueness, state transitions), reads and writes through the service DbContext', '404 / 409 / 422 via `AppException`'],
  ['10', 'Persistence', '`ServiceDbContext` (`Persistence/ServiceDbContext.cs`)', 'Global tenant query filters on reads. On `SaveChanges`: audit columns, TenantId stamping, cross-tenant write guard. Audit and outbox rows are committed in the same transaction (chapter 6)', '403 `TenantIsolationException`'],
  ['11', 'Response', 'Minimal API result', 'JSON (camelCase, enums as strings)', 'â€“']
], [4, 14, 22, 44, 16]);
H2('4.1 Code layout of a service');
TABLE(['Folder', 'Contains', 'Example (Product service)'], [
  ['`Domain/`', 'Entities and domain constants; no framework dependencies', '`Product`, `ProductCategory`, `ProductStatus`'],
  ['`Application/`', 'Request contracts, FluentValidation validators, event handlers, engines', '`ProductRequest`, `ProductValidator`'],
  ['`Infrastructure/`', 'DbContext, model configuration, seed data, EF migrations', '`ProductDbContext`, `Migrations/â€¦_InitialCreate`'],
  ['`Api/`', 'Endpoint mapping (thin)', '`Endpoints.Map(app)`'],
  ['`Program.cs`', 'Composition root: defaults, DbContext, messaging handlers, database initialization', '`AddMessaging(...).Handle<TenantActivated, TenantProjectionHandlers>()`']
], [18, 44, 38]);

// ======================================================================================
// 5. AUTHN / TENANT RESOLUTION
// ======================================================================================
H1('5. Authentication, authorization and tenant resolution');
H2('5.1 Four separate questions');
TABLE(['Question', 'Answered by', 'Where'], [
  ['Who are you? (authentication)', 'Token signature and lifetime', 'JwtBearer handler'],
  ['What may you do? (authorization)', 'Role policies, permission claims, workflow stage roles', 'Policies, `RequirePermission`, `WorkflowEngine`'],
  ['Which tenant are you acting in? (tenant identification)', 'Server-side membership (`TenantUser` row in the Identity database)', 'Written into the token (dev) or added by claims transformation (Entra)'],
  ['Can you reach other tenants\' data? (tenant isolation)', 'Query filters, write guards, tenant-keyed cache and storage paths', '`ServiceDbContext`, `TenantCache`, `IFileStorage`']
], [32, 38, 30]);
H2('5.2 Dev mode sign-in (default locally and in the dev environment)');
D('06-login', 'Dev-mode sign-in and the resulting token.');
TABLE(['#', 'Where', 'What happens', 'Data'], [
  ['1', 'SPA `LoginComponent.ngOnInit`', 'Asks the Identity service which mode is active, to show either the password form or "Sign in with Microsoft"', 'GET `/api/identity/auth/config`'],
  ['2', 'SPA', '`AuthService.login(email, password)`', 'POST `/api/identity/auth/login`'],
  ['3', 'Identity endpoint', 'Returns 404 if `Auth:Mode` is not Dev (the endpoint is disabled with Entra)', 'â€“'],
  ['4', 'Identity', 'Looks up the user by lower-cased email, checks `IsActive`, verifies the PBKDF2 hash with `PasswordHasher`. A wrong password or unknown user gives 401 "Invalid credentials"', 'read `identity.Users`'],
  ['5', 'Identity `DbMembershipResolver.BuildAsync`', 'Platform admin: role PlatformAdmin, no tenant. Otherwise: the active `TenantUser` row (read with `IgnoreQueryFilters`, because this code is what decides the tenant), its Role and the role\'s permissions', 'read `TenantUsers`, `Roles`, `RolePermissions`, `Permissions`, `TenantProjections`'],
  ['6', 'Identity', 'For tenant users the local `TenantProjection.Status` must be Active, otherwise 403 "Tenant is <Status>." (for example Provisioning or Suspended)', 'read `TenantProjections`'],
  ['7', 'Identity', 'Updates `LastLoginAt`; `DevTokenIssuer.Issue` signs an HS256 JWT valid for 120 minutes', 'update `Users`'],
  ['8', 'SPA', 'Stores `{ accessToken, expiresAt, user }` in sessionStorage and navigates to the home route for the role: PlatformAdmin â†’ `/platform/dashboard`, TenantAdmin â†’ `/tenant/dashboard`, TenantUser â†’ `/products`', 'sessionStorage']
], [4, 20, 56, 20]);
H3('Token contents');
TABLE(['Claim', 'Example', 'Used by'], [
  ['`sub`', 'user id (GUID)', 'Product owner, audit actor id, workflow history'],
  ['`email`, `name`', 'ann@contoso.example, Ann Admin', 'Audit actor, UI profile'],
  ['`role`', 'TenantAdmin', 'Policies, workflow stage assignment'],
  ['`tenant_id`', 'GUID of the tenant', '`TenantContext.TenantId` â†’ query filters and stamping'],
  ['`tenant_code`', 'CONTOSO-160C', 'Tenant indicator in the UI'],
  ['`permission` (repeated)', 'products.read, products.write, users.manage, â€¦', '`RequirePermission` endpoint filters'],
  ['`iss` / `aud` / `exp`', 'producthub-dev / producthub / +120 min', 'Token validation']
], [22, 34, 44]);
H2('5.3 Microsoft Entra ID mode (production configuration)');
N([
  'SPA `AuthService.loginWithEntra()` loads `@azure/msal-browser` on demand and runs `loginPopup` (OpenID Connect authorization code flow with PKCE) for the API scope from `/auth/config`.',
  'The SPA calls `GET /api/identity/me` with the Entra access token and stores the returned profile together with the token.',
  'Every service validates Entra tokens: authority `https://login.microsoftonline.com/<tenant>/v2.0`, audience = the API app id URI.',
  '`MembershipClaimsTransformation` reads the `oid` claim. In the Identity service it uses `DbMembershipResolver` directly; in the other services `HttpMembershipResolver` calls `GET <Identity>/api/identity/internal/membership?externalId=&email=` with the `X-Internal-Key` header. Results are cached in memory for 2 minutes per `oid`.',
  'The resolver finds the user by `ExternalId`, or by email on the first sign-in (and then stores the `oid`). It returns role, tenant and permissions, which are added as claims. From here the pipeline is identical to dev mode.'
]);
NOTE('Entra mode is implemented and compiles, but the automated tests exercise dev mode only. Validate it against a real Entra tenant before relying on it.', 'warn');
H2('5.4 Roles and permissions (seeded by `IdentitySeed`)');
TABLE(['Role', 'Permissions', 'Tenant claim'], [
  ['PlatformAdmin', 'tenants.manage, plans.manage, workflow.approve, audit.read', 'none'],
  ['TenantAdmin', 'products.read, products.write, users.manage, settings.manage, subscription.manage, audit.read', 'yes'],
  ['TenantUser', 'products.read, products.write', 'yes']
], [18, 62, 20]);

// ======================================================================================
// 6. DATA ACCESS & ISOLATION
// ======================================================================================
H1('6. Data access and tenant isolation internals');
P('Each service has one DbContext deriving from `ServiceDbContext` (or `TenantProjectionDbContext`, which adds the `TenantProjections` table for Identity and Product). The base class implements isolation once for all services.');
H2('6.1 Reads: global query filters');
P('During model building, every entity implementing `ITenantScoped` receives this filter, evaluated per DbContext instance:');
CODE('e => BypassTenantFilter || e.TenantId == CurrentTenantId\n\nCurrentTenantId    = ITenantContext.TenantId                    (from the token)\nBypassTenantFilter = Tenant.IsSystem                            (background work)\n                  || (PlatformAdminSeesAll && Tenant.IsPlatformAdmin)');
TABLE(['Service', '`PlatformAdminSeesAll`', 'Effect'], [
  ['Tenant', 'true', 'Platform admins see all tenants, configurations, subscriptions and audit'],
  ['Identity', 'true', 'Platform admins can count users per tenant'],
  ['Workflow', 'true', 'Platform admins see the registration workflows (platform scope) and all instances'],
  ['Product', '**false**', 'Platform admins cannot read tenant product data; they only get aggregate counts from `/api/products/admin/usage` (explicit `IgnoreQueryFilters`)']
], [18, 22, 60]);
P('Because of the filter, an ordinary lookup such as `db.Products.FirstOrDefaultAsync(p => p.Id == id)` is translated to SQL with an extra `AND TenantId = @tenant`. A record belonging to another tenant is simply not found, so the API returns 404 and does not even reveal that it exists.');
H2('6.2 Writes: SaveChanges guard');
P('`ServiceDbContext.Stamp()` runs before every `SaveChanges`:');
B([
  '**Audit columns** on every `Entity`: `CreatedAt` / `CreatedBy` on insert, `UpdatedAt` / `UpdatedBy` on update. The user is the caller\'s name, `system` for background work, or `anonymous`.',
  '**Tenant stamping:** a new `ITenantScoped` row with an empty TenantId receives the caller\'s tenant.',
  '**Cross-tenant guard:** unless the bypass applies, inserting a row for another tenant, modifying or deleting a row whose *original* TenantId differs from the caller\'s, or changing TenantId at all throws `TenantIsolationException`, which is returned as 403.'
]);
H2('6.3 Audit and outbox in the same unit of work');
B([
  '`db.Audit(action, entityType, entityId, details, tenantId?)` adds an `AuditLog` row. The tenant is the caller\'s, or `Guid.Empty` for anonymous and platform actions unless given explicitly.',
  '`db.Publish(event, tenantId?)` adds an `OutboxMessage` containing an `EventEnvelope { EventId, Type, TenantId, OccurredAt, Payload(JSON) }`.',
  'Both are only tracked changes. A single `SaveChangesAsync` commits the business change, the audit entry and the outgoing event together, or none of them.'
]);
H2('6.4 Other tenant-aware resources');
TABLE(['Resource', 'Isolation mechanism'], [
  ['Cache', '`TenantCache` prefixes every key with `<tenantId>:` (used for the category list, 5-minute expiry)'],
  ['Files', '`IFileStorage` builds paths as `<tenantId:N>/<path>` from the server context, rejects `..` and empty segments, and refuses an empty tenant. Locally `LocalFileStorage` (`.data/files`); in Azure `BlobFileStorage` (container `tenant-files`, managed identity)'],
  ['Background processing', 'Event handlers run with `TenantContext.UseSystem()`; the tenant comes from the event payload and is written explicitly'],
  ['Tenant status', 'Identity (sign-in, user creation) and Product (every request) check the local `TenantProjection`, which is kept current by events']
], [22, 78]);

// ======================================================================================
// 7. MESSAGING
// ======================================================================================
H1('7. Messaging internals: outbox, transport, inbox');
D('04-outbox-inbox', 'Reliable event delivery: transactional outbox, retries, idempotent consumer.');
H2('7.1 Publishing (outbox)');
N([
  'The handler calls `db.Publish(new SomeEvent(...))` and then `SaveChangesAsync()`; the `OutboxMessage` row (Status Pending) commits with the business data.',
  '`OutboxDispatcher` (a hosted `BackgroundService` in every service) wakes every `Messaging:OutboxPollMs` (1,500 ms). It opens a system-scoped DbContext and reads up to 20 messages with `Status = Pending AND NextAttemptAt <= now`, oldest first.',
  'For each message it deserializes the envelope and calls `IEventTransport.SendAsync`.',
  'On success: `Status = Sent`, `SentAt = now`.',
  'On failure: `Attempts++`, error text stored, `NextAttemptAt = now + min(300, 2^Attempts)` seconds (2, 4, 8 â€¦ 300). After `Messaging:MaxAttempts` (8) the message becomes `Failed` and an error is logged ("dead-lettered"). Failed rows are not retried automatically; set them back to Pending to retry.'
]);
H2('7.2 Transports');
TABLE(['Provider', 'Used in', 'Send', 'Receive'], [
  ['`ServiceBus`', 'Azure, docker compose', '`ServiceBusTransport` â†’ topic `events`. `MessageId = EventId` (enables duplicate detection, 10-minute window), `Subject = event type`, application property `sender = <service>`', '`ServiceBusConsumer`: one processor on subscription `<service>`, up to 4 concurrent messages, manual completion. Messages sent by the service itself are completed without processing'],
  ['`Http`', 'Local `dotnet run`', '`HttpTransport`: POST the envelope to `<subscriber>/internal/events` for every configured subscriber, with header `X-Internal-Key`. Any non-2xx response fails the whole send, so it is retried; subscribers that already succeeded receive a duplicate, which the inbox absorbs', 'Endpoint `/internal/events` (mapped only in Http mode): checks the key, then calls `EventDispatcher`'],
  ['`InProcess`', 'Automated tests', '`InProcessBroker` calls the other registered services\' dispatchers directly', 'same'],
  ['`None`', 'Single-service tests', 'Discards (outbox rows still written, so tests can assert them)', 'â€“']
], [12, 16, 40, 32]);
H2('7.3 Consuming (inbox)');
P('`EventDispatcher.DispatchAsync(envelope)`:');
N([
  'Finds the handler registered for `envelope.Type` (`AddMessaging(...).Handle<TEvent, THandler>()`). Events a service does not handle are ignored.',
  'Creates a DI scope, switches the tenant context to system, and resolves the service DbContext.',
  'If a `ProcessedMessages` row `(EventId, HandlerName)` exists, logs "Skipping duplicate" and returns.',
  'Otherwise, inside the EF execution strategy (retries transient SQL errors): begin transaction, run the handler (its own changes, audit and new outbox events), insert the ProcessedMessage row, save, commit. The work and the "processed" marker are atomic.',
  'Handlers are also written defensively: each checks the current state first (for example "registration is still UnderReview") and does nothing if the work was already done.'
]);
P('If a handler throws on Service Bus, the message is not completed. It is delivered again, and after 5 deliveries (`MaxDeliveryCount`) it moves to the subscription\'s dead-letter queue, where the `alert-deadletters-*` metric alert fires. On the HTTP transport, a failing consumer returns 500, so the sender\'s outbox retries with back-off.');
H2('7.4 Event catalogue');
TABLE(['Event', 'Publisher (trigger)', 'Consumers â†’ effect', 'Key payload'], [
  ['TenantRegistrationSubmitted', 'Tenant (email verified)', 'Workflow â†’ start approval instance', 'RegistrationId, organization, admin, plan'],
  ['TenantRegistrationApproved', 'Workflow (approval reaches Approved)', 'Tenant â†’ provision tenant', 'RegistrationId, ApprovedBy, Comment'],
  ['TenantRegistrationRejected', 'Workflow (reaches Rejected)', 'Tenant â†’ registration Rejected, email', 'RegistrationId, RejectedBy, Reason'],
  ['TenantProvisioningCompleted', 'Tenant (tenant rows created)', 'Identity â†’ create admin user and membership', 'TenantId, code, name, admin email/name, **password hash**, plan limits, features'],
  ['TenantAdminAssociated', 'Identity (admin created)', 'Tenant â†’ activate tenant', 'TenantId, UserId, Email'],
  ['TenantActivated', 'Tenant (tenant Active)', 'Identity, Product â†’ projection Active with limits', 'TenantId, code, name, plan, MaxProducts, MaxUsers, features'],
  ['TenantStatusChanged', 'Tenant (suspend / re-activate)', 'Identity, Product â†’ projection status', 'TenantId, Status'],
  ['TenantSubscriptionChanged', 'Tenant (plan change)', 'Identity, Product â†’ limits and features', 'TenantId, plan, MaxProducts, MaxUsers, features']
], [24, 22, 30, 24]);
NOTE('The provisioning event carries the administrator\'s password hash (never the password) so the Identity service can create the account. That is a deliberate prototype trade-off. In Entra mode no password is needed; the user is linked by email on first sign-in.');

// ======================================================================================
// 8. END-TO-END FLOWS
// ======================================================================================
H1('8. End-to-end flows');
P('Each flow lists the steps in order. "SPA" steps run in the browser; service names refer to the ASP.NET Core APIs; table names refer to the owning schema.');

H2('8.1 Opening the application');
TABLE(['#', 'Where', 'What happens', 'Data'], [
  ['1', 'Browser', 'Downloads `index.html`, `main.js`, `styles.css` (from `ng serve`, nginx or Static Web Apps)', 'â€“'],
  ['2', 'SPA initializer', '`ConfigService.load()`', 'GET `/config.json`'],
  ['3', 'SPA router', 'Lazy-loads `LandingComponent`', 'â€“'],
  ['4', 'SPA â†’ Tenant', 'Loads the plans shown on the page', 'GET `/api/tenant/plans` (anonymous)'],
  ['5', 'Tenant', 'Returns active plans ordered by `SortOrder`; features are split from the comma-separated column', 'read `tenant.SubscriptionPlans`']
], [4, 18, 58, 20]);

H2('8.2 Tenant registration and email verification');
D('03-registration', 'Registration submission and email verification.');
TABLE(['#', 'Where', 'What happens', 'Data'], [
  ['1', 'SPA `RegisterComponent`', 'Four reactive form groups (organization, address, administrator, plan and terms). Each step is validated before Continue; the password needs 8+ characters with upper case, lower case and a digit, and must match its confirmation', 'form state'],
  ['2', 'SPA â†’ Tenant', 'Submits the merged form', 'POST `/api/tenant/registrations`'],
  ['3', 'Tenant filter', '`RegisterTenantValidator`: required fields, email formats, organization type list, password strength, `AcceptTerms == true`', '400 on failure'],
  ['4', 'Tenant handler', 'The plan code must be active (422 otherwise). The admin email must not have a non-rejected registration (409)', 'read `SubscriptionPlans`, `TenantRegistrations`'],
  ['5', 'Tenant handler', 'Hashes the password (PBKDF2). Creates a 32-byte random URL-safe token and stores only its SHA-256 hash, with expiry now + 24 h. Status = PendingEmailVerification', 'â€“'],
  ['6', 'Tenant handler', 'INSERT registration + AuditLog `Registration.Created` (platform scope, actor anonymous); one SaveChanges', 'write `TenantRegistrations`, `AuditLogs`'],
  ['7', 'Tenant handler', '`IEmailSender.SendAsync` with the link `<Web:BaseUrl>/verify-email?registrationId=â€¦&token=â€¦` (`LogEmailSender` writes it to the log)', 'log'],
  ['8', 'Tenant â†’ SPA', '201 `{ registrationId, status, devVerificationToken }`. The token is returned only when `Dev:ExposeVerificationToken` is true (forced off in production)', 'â€“'],
  ['9', 'SPA', 'Stores the reference in `localStorage[\'ph.lastRegistration\']`; shows "Check your email" (in dev also a "Verify now" shortcut)', 'localStorage'],
  ['10', 'SPA `VerifyEmailComponent` â†’ Tenant', 'Reads `registrationId` and `token` from the query string', 'POST `/api/tenant/registrations/verify`'],
  ['11', 'Tenant handler', 'If the status is not PendingEmailVerification, returns the current status (idempotent). Checks the expiry (422) and compares SHA-256(token) with the stored hash (422 on mismatch)', 'read `TenantRegistrations`'],
  ['12', 'Tenant handler', 'Status = UnderReview, EmailVerifiedAt; AuditLog `Registration.EmailVerified`; **Outbox `TenantRegistrationSubmitted`**; one SaveChanges (atomic)', 'write `TenantRegistrations`, `AuditLogs`, `OutboxMessages`']
], [4, 20, 58, 18]);

H2('8.3 Approval workflow instance creation (asynchronous)');
TABLE(['#', 'Where', 'What happens', 'Data'], [
  ['1', 'Tenant `OutboxDispatcher`', 'Within about 1.5 s sends `TenantRegistrationSubmitted`', 'update `tenant.OutboxMessages`'],
  ['2', 'Workflow `EventDispatcher`', 'Inbox check, then transaction', 'read/write `workflow.ProcessedMessages`'],
  ['3', 'Workflow `RegistrationSubmittedHandler`', 'Calls `WorkflowEngine.StartAsync("tenant-registration-approval", subjectType "TenantRegistration", subjectId = registrationId, title "Register tenant: <org>", summary = event JSON, tenant = Guid.Empty)`', 'â€“'],
  ['4', 'Workflow engine', 'Loads the active definition and its stages. If an instance already exists for (definition, subject), it is returned (idempotent; also backed by a unique index)', 'read `WorkflowDefinitions`, `WorkflowStages`, `WorkflowInstances`'],
  ['5', 'Workflow engine', 'Creates the instance at the initial stage "Under review" (AssignedRole PlatformAdmin); WorkflowApproval row action "start"; AuditLog `Workflow.Started`', 'write `WorkflowInstances`, `WorkflowApprovals`, `AuditLogs`']
], [4, 24, 54, 18]);
P('From now on the item appears in the platform administrator\'s inbox (`GET /api/workflow/instances/inbox` returns InProgress instances whose current stage is assigned to the caller\'s role) and in the shell badge.');

H2('8.4 Registration status tracking');
P('`RegistrationStatusComponent` polls `GET /api/tenant/registrations/{id}/status` every 5 s until the status is Completed or Rejected. The endpoint is anonymous; the unguessable registration GUID acts as the tracking reference. It returns the organization, status, plan, rejection reason, tenant code and four steps (submitted, email verified, platform review, provisioned and active) whose `done` flags are computed from the timestamps and status.');

H2('8.5 Platform dashboard');
TABLE(['#', 'Call', 'Service work'], [
  ['1', 'GET `/api/tenant/admin/dashboard`', 'Groups tenants by status, registrations by status, current subscriptions by plan, and registrations per month (last 6 months)'],
  ['2', 'GET `/api/tenant/admin/tenants?pageSize=100`', 'Tenant rows with their current plan (correlated subquery)'],
  ['3', 'GET `/api/tenant/admin/registrations`', 'Latest 200 registrations'],
  ['4', 'GET `/api/identity/admin/usage`', 'Number of `TenantUsers` per tenant'],
  ['5', 'GET `/api/products/admin/usage`', 'Number of products per tenant (`IgnoreQueryFilters`, counts only)']
], [4, 38, 58]);
P('All five run in parallel (`forkJoin`). The usage calls fall back to empty lists if a service is down, so the dashboard still renders. Charts use Chart.js through PrimeNG `p-chart`.');

H2('8.6 Approving a registration and provisioning the tenant');
D('05-approval-chain', 'Approval decision followed by the asynchronous provisioning chain (five events across three services).');
TABLE(['#', 'Where', 'What happens', 'Data'], [
  ['1', 'SPA `ApprovalsComponent`', 'Loads registrations and workflow instances; the Review dialog finds the InProgress instance whose `subjectId` equals the registration id', 'GET tenant `/admin/registrations`, GET workflow `/instances`'],
  ['2', 'SPA â†’ Workflow', 'Approve and provision', 'POST `/api/workflow/instances/{id}/approve { comment }`'],
  ['3', 'Workflow `WorkflowEngine.ActAsync`', 'Loads the instance with its stage and definition. Must be InProgress (else 422). `ctx.Role` must equal the stage\'s AssignedRole (else 403). Finds the transition named "approve" from the current stage. Rejecting requires a comment', 'read workflow tables'],
  ['4', 'Workflow', 'Adds a WorkflowApproval row (from, to, action, actor, comment); moves to the "Approved" terminal stage; Status = Approved, CompletedAt; **Outbox `TenantRegistrationApproved`**; AuditLog `Workflow.approve`; one SaveChanges', 'write `WorkflowInstances`, `WorkflowApprovals`, `OutboxMessages`, `AuditLogs`'],
  ['5', 'Workflow â†’ SPA', '200 with the instance and its history. The SPA adds the registration to its "awaiting" set and polls the registration list every 1.5 s', 'â€“'],
  ['6', 'Tenant `RegistrationApprovedHandler`', 'Ignores the event unless the registration is UnderReview. Looks up the requested plan (falls back to Free). Generates a unique tenant code: up to 8 upper-case letters or digits from the name, a dash and 4 random hex digits (for example CONTOSO-160C)', 'read `TenantRegistrations`, `SubscriptionPlans`, `Tenants`'],
  ['7', 'Tenant', 'INSERT `Tenant` (Status Provisioning), `TenantConfiguration` (display name, support email), `TenantSubscription` (plan, IsCurrent). Registration â†’ Approved with TenantId and TenantCode. AuditLog `Tenant.Provisioned`. **Outbox `TenantProvisioningCompleted`**', 'write tenant schema'],
  ['8', 'Identity `ProvisioningHandler`', 'Upserts `TenantProjection` (Provisioning, plan limits, features). Fails if the email already belongs to a tenant. Creates `User` (with the password hash) and `TenantUser` with role TenantAdmin. AuditLog `TenantAdmin.Created`. **Outbox `TenantAdminAssociated`**', 'write identity schema'],
  ['9', 'Tenant `TenantAdminAssociatedHandler`', 'Only if the tenant is still Provisioning: Status Active, ActivatedAt; registration â†’ Completed; AuditLog `Tenant.Activated`; **Outbox `TenantActivated`**; save; then sends the activation email', 'write tenant schema'],
  ['10', 'Identity and Product `TenantProjectionHandlers`', 'Upsert the projection: Active, plan code, MaxProducts, MaxUsers, features', 'write `TenantProjections`'],
  ['11', 'SPA', 'The poll sees Completed: the row shows "Active" with the tenant code; polling stops', 'GET `/admin/registrations`']
], [4, 22, 56, 18]);
NOTE('Typical local timing from Approve to Active is 3â€“8 seconds: five event hops, each waiting up to one 1.5 s outbox poll. In Azure, a service scaled to zero adds its cold start; the KEDA Service Bus scaler wakes it when messages arrive. Sign-in is refused with "Tenant is Provisioning." until step 10 completes in the Identity service.');
H3('Rejection');
P('`POST /instances/{id}/reject { comment }` follows the same path to the Rejected terminal stage and publishes `TenantRegistrationRejected`. The Tenant service sets the registration to Rejected with the reason (shown on the status page) and sends an email. No tenant is created, and the administrator cannot sign in (401, because no user exists).');

H2('8.7 Tenant administrator dashboard');
TABLE(['Call', 'Service work'], [
  ['GET `/api/tenant/me`', 'TenantMember policy. Tenant by `ctx.TenantId`; configuration and current subscription through the filtered sets (only this tenant\'s rows exist from the context\'s point of view)'],
  ['GET `/api/products/summary`', 'Counts by status and category, inventory value (price Ã— stock of Active products), 5 most recent products, projection limits'],
  ['GET `/api/identity/users`', 'TenantAdmin + users.manage; filtered `TenantUsers` with user and role'],
  ['GET `/api/workflow/stats`', 'Instance counts by status (filtered) and pendingForMe for the caller\'s role']
], [32, 68]);

H2('8.8 Product categories, listing and search');
TABLE(['#', 'Where', 'What happens'], [
  ['1', 'Product group', 'Every `/api/products` route requires TenantMember, then `RequireActiveTenant` reads the caller\'s `TenantProjection`; a missing or non-Active tenant gets 403 "Tenant unavailable"'],
  ['2', 'GET `/categories`', '`TenantCache.GetOrCreateAsync("categories")` with key `<tenantId>:categories` and 5-minute expiry. On the first call for a tenant, the four default categories (General, Hardware, Software, Services) are inserted for that tenant. Creating or deleting a category evicts the cache entry'],
  ['3', 'SPA `ProductListComponent`', 'PrimeNG lazy table; `onLazyLoad` supplies page, page size and sort column. The search box is debounced by 300 ms; category and status dropdowns reload immediately'],
  ['4', 'GET `/api/products?q=&categoryId=&status=&sort=&page=&pageSize=`', 'Filtered `Products` with Category; `q` matches name, SKU or description; sort `name`, `-name`, `price`, `-price`, `sku` (default newest first); page size clamped to 1â€“100; returns `{ items, total, page, pageSize }`']
], [4, 30, 66]);

H2('8.9 Creating a product');
D('07-product-create', 'Product creation with plan limit, tenant-scoped category check and TenantId stamping.');
TABLE(['#', 'Where', 'What happens', 'Data'], [
  ['1', 'SPA `ProductFormComponent`', 'Reactive form: SKU pattern `[A-Za-z0-9._-]`, name â‰¤ 200, category required, price â‰¥ 0, stock â‰¥ 0, status Draft/Active/Archived. "+" opens a dialog to add a category', 'form state'],
  ['2', 'SPA â†’ Product', 'Submit', 'POST `/api/products`'],
  ['3', 'Product filters', 'TenantMember, RequireActiveTenant, `ProductValidator` (400), products.write (403)', 'read `TenantProjections`'],
  ['4', 'Product handler', 'Product count (filtered to the tenant) must be below `MaxProducts` from the projection, else 422 "Your <plan> plan allows up to N products"', 'count `Products`'],
  ['5', 'Product handler', 'The category must exist in the filtered set (a foreign tenant\'s category id gives 422 "Unknown category."). The SKU must be unique within the tenant (409)', 'read `ProductCategories`, `Products`'],
  ['6', 'Product handler', 'INSERT `Product` with OwnerUserId and OwnerName from the token; SaveChanges stamps TenantId and the audit columns; AuditLog `Product.Created`', 'write `Products`, `AuditLogs`'],
  ['7', 'Product â†’ SPA', '201 with the product. The SPA navigates to `/products/{id}`, which loads GET `/api/products/{id}`', 'â€“']
], [4, 22, 56, 18]);
P('Editing (PUT) repeats the category and SKU checks; deleting (DELETE) also removes the stored image. Both locate the row through the filtered set, so another tenant\'s id always gives 404.');

H2('8.10 Product images (file storage)');
TABLE(['#', 'What happens'], [
  ['1', 'SPA `ProductDetailComponent` posts `multipart/form-data` to POST `/api/products/{id}/image`'],
  ['2', 'The plan must include the `product-images` feature (Basic and Premium), else 422. Size 1 byte to 2 MB; content type PNG, JPEG or WebP'],
  ['3', 'Path `products/<productId:N>/image` is saved through `IFileStorage`, which prefixes `<tenantId:N>/`. Locally a file plus a `.ct` sidecar holding the content type; in Azure a block blob in `tenant-files` with its Content-Type header, written with the managed identity'],
  ['4', '`ImagePath` and `ImageContentType` are stored on the product; AuditLog `Product.ImageUploaded`'],
  ['5', 'GET `/api/products/{id}/image` loads the product through the filtered set, then streams the file. The SPA fetches it as a Blob and shows it with `URL.createObjectURL`, revoked when the component is destroyed']
], [4, 96]);

H2('8.11 What happens when a user tries to access another tenant\'s data');
D('08-cross-tenant', 'A Fabrikam user requests a Contoso product by id.');
P('The same mechanism protects every tenant-scoped table: users (`TenantUsers`), configuration, subscriptions, audit, workflow instances and categories. A tenant id supplied in the URL, query string, body or an `X-Tenant-Id` header is ignored, because no endpoint reads one. This is proven by the test `Tenant_id_supplied_by_the_client_is_ignored`.');

H2('8.12 User management');
TABLE(['Action', 'Call', 'Server rules'], [
  ['List', 'GET `/api/identity/users`', 'TenantAdmin + users.manage; filtered TenantUsers'],
  ['Create', 'POST `/api/identity/users { email, displayName, role, password }`', 'Tenant projection Active; filtered member count < MaxUsers (422); email globally unique (409); INSERT User and TenantUser for the caller\'s tenant; AuditLog'],
  ['Update', 'PUT `/api/identity/users/{id}`', 'Membership found through the filter (404 otherwise); admins cannot demote or deactivate themselves (422)'],
  ['Delete', 'DELETE `/api/identity/users/{id}`', 'Not yourself (422); deleting the User cascades to the TenantUser row'],
  ['Roles panel', 'GET `/api/identity/roles`', 'TenantMember; roles except PlatformAdmin with their permissions']
], [12, 38, 50]);

H2('8.13 Subscription change (simulated activation)');
TABLE(['#', 'Where', 'What happens'], [
  ['1', 'SPA `SubscriptionComponent`', 'A confirmation dialog, then POST `/api/tenant/me/subscription { planCode }`'],
  ['2', 'Tenant', 'TenantMember + subscription.manage. The plan must be active (404); switching to the current plan gives 409. Current subscription: IsCurrent = false, Status Replaced, EndedAt. A new TenantSubscription is inserted. AuditLog `Subscription.Changed` ("free -> premium"). **Outbox `TenantSubscriptionChanged`**'],
  ['3', 'Identity, Product', 'Projection plan code, MaxProducts, MaxUsers and features are updated. New limits and features (for example images) apply from that moment'],
  ['4', 'SPA', 'Reloads `/me` and the history (GET `/me/subscription/history`)']
], [4, 22, 74]);
P('No payment provider is involved. A real implementation would create the subscription as pending and activate it from a payment webhook.');

H2('8.14 Tenant settings and audit');
B([
  'PUT `/api/tenant/me/settings`: TenantMember + settings.manage + `SettingsValidator` (hex color, email, lengths); updates the tenant\'s `TenantConfiguration` found through the filter; AuditLog `Settings.Updated`.',
  'GET `/api/tenant/me/audit?page=`: audit.read; filtered AuditLogs, 50 per page, newest first. Note that each service keeps its own AuditLog table; this page shows the Tenant service\'s entries.',
  'GET `/api/tenant/admin/audit`: platform-wide view of the Tenant service\'s audit entries across all tenants, with an optional tenant filter.'
]);

H2('8.15 Suspending and re-activating a tenant');
D('09-suspension', 'Suspension propagates to the other services through TenantStatusChanged.');
TABLE(['#', 'Where', 'What happens'], [
  ['1', 'SPA `PlatformTenantsComponent`', 'The Suspend dialog requires a reason; POST `/api/tenant/admin/tenants/{id}/suspend { reason }`'],
  ['2', 'Tenant', 'PlatformAdmin. Only an Active tenant can be suspended (422). Status Suspended, SuspensionReason; AuditLog `Tenant.Suspended`; **Outbox `TenantStatusChanged`**'],
  ['3', 'Identity, Product', 'Projection status = Suspended'],
  ['4', 'Effect', 'Product: every request from that tenant gets 403 "Tenant unavailable", even with a still-valid token. Identity: sign-in gets 403 "Tenant is Suspended."; user creation is refused'],
  ['5', 'Re-activation', 'POST `/admin/tenants/{id}/activate` (Suspended only) reverses this with another TenantStatusChanged']
], [4, 22, 74]);
NOTE('Tokens issued before a suspension stay valid for up to 120 minutes. Only the Product service checks tenant status on every request. Identity checks it at sign-in and when creating users. The Tenant service `/me` endpoints (including settings and subscription changes), the Identity user list and the Workflow endpoints keep working for a suspended tenant until the token expires. Applying a `RequireActiveTenant`-style filter in those services, or shortening token lifetimes, would close that gap.', 'warn');

H2('8.16 Generic tenant workflows');
P('Tenants can start the seeded `generic-approval` definition for their own items: POST `/api/workflow/instances { definitionCode, subjectType, subjectId, title }` (TenantMember). The instance gets the caller\'s TenantId, so it is visible only to that tenant; its "Under review" stage is assigned to TenantAdmin. Starting `tenant-registration-approval` this way is refused (403), because only the system may start it. Platform admins can add definitions with POST `/api/workflow/definitions`; the validator requires exactly one initial stage, at least one terminal stage with an outcome, unique stage names and valid transitions.');

// ======================================================================================
// 9. DATABASE
// ======================================================================================
H1('9. Database');
H2('9.1 Schemas and ownership');
TABLE(['Schema', 'Tables', 'Written by', 'Read by'], [
  ['`identity`', 'Users, TenantUsers, Roles, Permissions, RolePermissions, TenantProjections, AuditLogs, OutboxMessages, ProcessedMessages', 'Identity service only', 'Identity service only'],
  ['`tenant`', 'SubscriptionPlans, TenantRegistrations, Tenants, TenantConfigurations, TenantSubscriptions, AuditLogs, OutboxMessages, ProcessedMessages', 'Tenant service only', 'Tenant service only'],
  ['`product`', 'ProductCategories, Products, TenantProjections, AuditLogs, OutboxMessages, ProcessedMessages', 'Product service only', 'Product service only'],
  ['`workflow`', 'WorkflowDefinitions, WorkflowStages, WorkflowTransitions, WorkflowInstances, WorkflowApprovals, AuditLogs, OutboxMessages, ProcessedMessages', 'Workflow service only', 'Workflow service only']
], [12, 52, 18, 18]);
P('No service reads another schema. Data that one service needs from another (tenant status and plan limits) is copied into `TenantProjections` by events. Every schema has its own `__EFMigrationsHistory` table.');
H2('9.2 Startup initialization');
N([
  '`InitializeDatabaseAsync<TDb>` runs at the end of `Program.cs` with a system tenant context.',
  'SQLite: `EnsureCreated` (schemas are ignored by SQLite).',
  'SQL Server and Azure SQL: `Migrate()` when `Database:AutoMigrate` is true (local default). If several services start at once on an empty server, the losers get SQL error 1801 ("database already exists") and retry up to 5 times. In Azure `AutoMigrate` is false, and the CD pipeline runs EF migration bundles before deploying new containers.',
  'Seeding (idempotent): Tenant: the Free, Basic and Premium plans. Identity: permissions, the three roles and the platform administrator from `Seed:PlatformAdmin`. Workflow: the two workflow definitions.'
]);
H2('9.3 Seeded plans');
TABLE(['Plan', 'Price / month', 'Max users', 'Max products', 'Features'], [
  ['Free', '$0', '3', '10', 'product-catalog'],
  ['Basic', '$29', '10', '100', 'product-catalog, product-images, audit-history'],
  ['Premium', '$99', '50', '1000', 'product-catalog, product-images, audit-history, advanced-analytics, priority-support']
], [14, 14, 12, 14, 46]);
H2('9.4 Connections and resilience');
B([
  'Provider and connection string are resolved per DbContext from configuration (`Database:Provider`, `ConnectionStrings:Default`).',
  'SQL Server provider: `EnableRetryOnFailure(5, 10 s)` absorbs transient faults and the roughly one-minute resume of a paused serverless database.',
  'Azure: `Authentication=Active Directory Managed Identity; User Id=<client id of the user-assigned identity>`; no SQL password exists (Entra-only authentication on the server).'
]);

// ======================================================================================
// 10. AZURE RUNTIME
// ======================================================================================
H1('10. Azure runtime path');
D('10-azure', 'Azure resources and how a request and an event travel between them.');
H2('10.1 A request in Azure');
N([
  'The browser loads the SPA from **Static Web Apps**. The CD pipeline wrote `config.json` with `apiBaseUrl` = the APIM gateway URL, plus `staticwebapp.config.json` with the SPA fallback to `index.html`.',
  'The SPA calls `https://apim-producthub-<env>.azure-api.net/api/<service>/â€¦`. **API Management** answers the CORS preflight for the SPA origin, rejects any path containing `/internal/` with 404, and chooses the backend by path prefix (`set-backend-service`) to forward to the Container App FQDN. It strips `X-Powered-By`, adds `X-Content-Type-Options`, and logs errors and a 25 % sample to Application Insights.',
  'The **Container App** (ingress port 8080, HTTPS only) runs the same pipeline as locally (chapter 4). Configuration comes from environment variables set by Bicep, Key Vault secret references (`jwt-signing-key`, `internal-key`) and App Configuration (loaded at startup when `AppConfig:Endpoint` is set, using the managed identity).',
  'Database access uses Azure SQL over TLS with the user-assigned managed identity (`AZURE_CLIENT_ID` tells `DefaultAzureCredential` which identity to use).'
]);
H2('10.2 An event in Azure');
N([
  'The outbox dispatcher sends to the Service Bus topic `events` using `DefaultAzureCredential` (role Azure Service Bus Data Owner; local and SAS authentication are disabled on the namespace).',
  'The topic fans out to four subscriptions named after the services. Duplicate detection (10 minutes) drops a resend with the same MessageId.',
  'Each service\'s `ServiceBusConsumer` receives from its own subscription. Messages the service sent itself are completed and ignored.',
  'If a service is scaled to zero, the **KEDA azure-servicebus scale rule** (5 messages per replica on its subscription) starts a replica. Dev runs 0â€“2 replicas, prod 1â€“5.',
  'Poison messages move to the subscription dead-letter queue after 5 deliveries; the `DeadletteredMessages` metric alert notifies the configured email.'
]);
H2('10.3 Identities and permissions');
TABLE(['Principal', 'Role', 'Scope', 'Used for'], [
  ['User-assigned identity `id-producthub-<env>`', 'AcrPull', 'Shared container registry', 'Pulling images'],
  ['', 'Azure Service Bus Data Owner', 'Namespace', 'Send and receive events; KEDA scaler'],
  ['', 'Storage Blob Data Contributor', 'Storage account', 'Product images'],
  ['', 'Key Vault Secrets User', 'Key Vault', 'Secret references'],
  ['', 'App Configuration Data Reader', 'App Configuration', 'Startup settings'],
  ['', 'Member of the SQL admin Entra group', 'Azure SQL server', 'Database access'],
  ['Pipeline service principal', 'Contributor + User Access Administrator; AcrPush; SQL admin group', 'Resource groups, registry, database', 'Deploying infrastructure, images and migrations']
], [26, 28, 20, 26]);

// ======================================================================================
// 11. ERRORS
// ======================================================================================
H1('11. Error handling and status codes');
TABLE(['Status', 'Raised by', 'Typical cause', 'Frontend behaviour'], [
  ['400', '`WithValidation<T>` filter (FluentValidation), bad JSON', 'Missing field, weak password, invalid SKU', 'Toast with the joined validation messages'],
  ['401', 'JwtBearer; login endpoint', 'No, expired or tampered token; wrong password', 'Interceptor signs out and redirects to /login (except on the login call)'],
  ['403', 'Policies, `RequirePermission`, `RequireActiveTenant`, workflow role check, `TenantIsolationException`', 'Wrong role, missing permission, suspended tenant, cross-tenant write', 'Toast with the problem detail'],
  ['404', '`AppException.NotFound`, or a row hidden by the tenant filter', 'Unknown id or another tenant\'s id', 'Toast; detail pages navigate back to the list'],
  ['409', '`AppException.Conflict`', 'Duplicate SKU, email or plan code; same plan selected', 'Toast'],
  ['422', '`AppException.Rule`', 'Plan limit reached, invalid state transition, expired token, missing rejection reason', 'Toast'],
  ['500', 'Any other exception (logged with stack trace)', 'Bug or infrastructure failure', 'Toast "An unexpected error occurred." (details are never sent to the client)']
], [8, 32, 32, 28]);
P('All error bodies are RFC 7807 problem details: `{ status, title, detail }`, plus `errors` for validation failures.');

// ======================================================================================
// 12. OBSERVABILITY & CONFIG
// ======================================================================================
H1('12. Observability and configuration');
H2('12.1 What to look for');
TABLE(['Signal', 'Where', 'Meaning'], [
  ['"Handled <Type> <EventId>"', 'Service logs / ContainerAppConsoleLogs_CL', 'An event was processed by this service'],
  ['"Skipping duplicate <Type>"', 'Service logs', 'A redelivery was absorbed by the inbox'],
  ['"Outbox message â€¦ dead-lettered"', 'Service logs', 'An event exhausted 8 send attempts; check `OutboxMessages.Error`'],
  ['"EMAIL to=â€¦"', 'Tenant service log', 'Verification, activation or rejection email (prototype sender)'],
  ['`requests`, `dependencies`, `exceptions`', 'Application Insights (OpenTelemetry, enabled when `APPLICATIONINSIGHTS_CONNECTION_STRING` is set)', 'Per-service latency, SQL and Service Bus calls, failures'],
  ['DeadletteredMessages', 'Service Bus metrics + alert', 'Consumer failing repeatedly'],
  ['`/health/live`, `/health/ready`', 'Container Apps probes', 'Process alive / database reachable']
], [30, 38, 32]);
H2('12.2 Configuration reference');
TABLE(['Key', 'Default (local)', 'Azure', 'Purpose'], [
  ['`Database:Provider`', 'SqlServer (start-local uses Sqlite)', 'SqlServer', 'EF provider'],
  ['`Database:AutoMigrate`', 'true', 'false', 'Apply migrations at startup'],
  ['`ConnectionStrings:Default`', 'local SQL / SQLite file', 'Azure SQL + managed identity', 'Database'],
  ['`Auth:Mode`', 'Dev', 'Dev (dev env), Entra (prod)', 'Token issuer'],
  ['`Auth:Dev:SigningKey`', 'development key', 'Key Vault secret', 'HS256 signing key'],
  ['`Auth:Entra:*`', 'â€“', 'TenantId, Audience, SpaClientId, ApiScope', 'Entra validation and SPA sign-in'],
  ['`Messaging:Provider`', 'Http', 'ServiceBus', 'Event transport'],
  ['`Messaging:Subscribers`', 'other services\' URLs', 'â€“', 'Http transport targets'],
  ['`Messaging:ServiceBusNamespace`', 'â€“', '`sb-producthub-<env>.servicebus.windows.net`', 'Service Bus endpoint'],
  ['`Messaging:InternalKey`', 'dev-internal-key', 'Key Vault secret', '`/internal/*` protection'],
  ['`Messaging:OutboxPollMs` / `MaxAttempts`', '1500 / 8', 'same (App Configuration can override)', 'Outbox behaviour'],
  ['`Storage:BlobEndpoint` / `LocalPath`', 'LocalPath `.data/files`', 'BlobEndpoint', 'File storage'],
  ['`Dev:ExposeVerificationToken`', 'true', 'true in dev, false in prod', 'Return the verification token in the API response'],
  ['`Cors:Origins`, `Web:BaseUrl`', 'http://localhost:4200', 'Static Web App URL', 'CORS and email links'],
  ['`Seed:PlatformAdmin:*`', 'admin@producthub.local / Admin#12345', 'set per environment', 'First platform administrator']
], [28, 22, 26, 24]);

// ======================================================================================
// APPENDICES
// ======================================================================================
H1('Appendix A. Endpoint catalogue');
TABLE(['Method & path', 'Auth', 'Purpose'], [
  ['GET /api/identity/auth/config', 'anonymous', 'Auth mode and Entra client settings'],
  ['POST /api/identity/auth/login', 'anonymous', 'Dev sign-in'],
  ['GET /api/identity/me', 'signed in', 'Profile, tenant, permissions'],
  ['GET/POST /api/identity/users; PUT/DELETE /users/{id}', 'TenantAdmin', 'User management'],
  ['GET /api/identity/roles', 'TenantMember', 'Roles and permissions'],
  ['GET /api/identity/admin/usage', 'PlatformAdmin', 'Users per tenant'],
  ['GET /api/identity/internal/membership', 'X-Internal-Key', 'Entra membership lookup (blocked at APIM)'],
  ['GET /api/tenant/plans', 'anonymous', 'Active plans'],
  ['POST /api/tenant/registrations; /verify; /{id}/resend-verification', 'anonymous', 'Registration'],
  ['GET /api/tenant/registrations/{id}/status', 'anonymous', 'Status tracking'],
  ['GET /api/tenant/admin/dashboard, /registrations, /tenants, /tenants/{id}, /audit', 'PlatformAdmin', 'Platform administration'],
  ['POST /api/tenant/admin/tenants/{id}/suspend | /activate', 'PlatformAdmin', 'Lifecycle'],
  ['GET/POST /api/tenant/admin/plans; PUT /plans/{id}', 'PlatformAdmin', 'Plan management'],
  ['GET /api/tenant/me; PUT /me/settings; POST /me/subscription; GET /me/subscription/history; GET /me/audit', 'TenantMember (+ permission)', 'Current tenant'],
  ['GET/POST /api/products; GET/PUT/DELETE /api/products/{id}', 'TenantMember, active tenant', 'Products'],
  ['GET/POST /api/products/categories; DELETE /categories/{id}', 'TenantMember', 'Categories'],
  ['POST/GET /api/products/{id}/image', 'TenantMember', 'Images'],
  ['GET /api/products/summary', 'TenantMember', 'Dashboard data'],
  ['GET /api/products/admin/usage', 'PlatformAdmin', 'Products per tenant'],
  ['GET/POST /api/workflow/definitions', 'signed in / PlatformAdmin', 'Definitions'],
  ['POST /api/workflow/instances; GET /instances, /instances/inbox, /instances/{id}', 'signed in (tenant-filtered)', 'Instances'],
  ['POST /api/workflow/instances/{id}/approve | /reject | /actions/{action}', 'role assigned to the stage', 'Decisions'],
  ['GET /api/workflow/stats', 'signed in', 'Counts and pending items'],
  ['POST /internal/events (Http transport only)', 'X-Internal-Key', 'Event delivery'],
  ['GET /health/live, /health/ready, /api/<service>/health', 'anonymous', 'Health'],
  ['GET /api/<service>/docs, /api/<service>/openapi/v1.json', 'anonymous', 'Swagger UI and OpenAPI']
], [50, 20, 30]);

H1('Appendix B. Screens referenced in the flows');
P('Screenshots from the automated walkthrough (`scripts/demo/demo-walkthrough.js`, output in `docs/demo`).');
const shots = [
  ['05-wizard-step4-plan-terms', 'Registration wizard, last step (section 8.2)'],
  ['08-registration-status-under-review', 'Registration status tracking (section 8.4)'],
  ['09-platform-dashboard', 'Platform dashboard (section 8.5)'],
  ['11-approval-dialog', 'Approval dialog (section 8.6)'],
  ['12-approvals-active', 'Registrations after provisioning (section 8.6)'],
  ['20-contoso-dashboard', 'Tenant administrator dashboard (section 8.7)'],
  ['17-contoso-products', 'Product list (section 8.8)'],
  ['15-product-create', 'Create product form (section 8.9)'],
  ['21-fabrikam-products-empty', 'Another tenant sees none of these products (section 8.11)'],
  ['25-fabrikam-subscription-premium', 'Subscription change (section 8.13)'],
  ['28-platform-contoso-suspended', 'Tenant suspension (section 8.15)'],
  ['30-contoso-login-blocked', 'Sign-in refused for a suspended tenant (section 8.15)']
];
for (const [f, c] of shots) if (fs.existsSync(path.join(SHOTS, `${f}.png`))) S(f, c);

// ======================================================================================
// DOCUMENT
// ======================================================================================
const doc = new Document({
  creator: 'ProductHub',
  title: 'MultiTenant SaaS Product Hub - End-to-end technical flow',
  features: { updateFields: true },
  styles: {
    default: { document: { run: { font: 'Calibri', size: 21 } } },
    paragraphStyles: [
      { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { size: 34, bold: true, color: BRAND }, paragraph: { spacing: { before: 240, after: 160 } } },
      { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { size: 27, bold: true, color: '1F2937' }, paragraph: { spacing: { before: 280, after: 120 }, keepNext: true } },
      { id: 'Heading3', name: 'Heading 3', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { size: 23, bold: true, color: '374151' }, paragraph: { spacing: { before: 200, after: 80 }, keepNext: true } }
    ]
  },
  numbering: {
    config: [
      { reference: 'bullets', levels: [0, 1].map((level) => ({ level, format: LevelFormat.BULLET, text: level ? 'â€“' : 'â€¢', alignment: AlignmentType.START, style: { paragraph: { indent: { left: 360 + level * 360, hanging: 240 } } } })) },
      ...numberingConfigs
    ]
  },
  sections: [
    { properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1200, bottom: 1200, left: 1300, right: 1300 } } }, children: title },
    {
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1200, bottom: 1200, left: 1300, right: 1300 }, pageNumbers: { start: 1 } } },
      headers: { default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: 'ProductHub Â· End-to-end technical flow', size: 16, color: '9CA3AF' })] })] }) },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: ['Page ', PageNumber.CURRENT, ' of ', PageNumber.TOTAL_PAGES], size: 16, color: '9CA3AF' })] })] }) },
      children: body
    }
  ]
});

Packer.toBuffer(doc).then((buf) => { fs.writeFileSync(OUT, buf); console.log('Wrote', OUT, Math.round(buf.length / 1024), 'KB'); });

