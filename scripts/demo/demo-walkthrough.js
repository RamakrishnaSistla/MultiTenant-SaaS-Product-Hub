// Browser walkthrough of the two-tenant scenario. Records a video and numbered screenshots.
//   cd scripts/demo; npm install playwright; npx playwright install chromium; node demo-walkthrough.js
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const BASE = process.env.BASE_URL || 'http://localhost:4200';
const OUT = path.resolve(__dirname, '../../docs/demo');
fs.mkdirSync(OUT, { recursive: true });
const PASSWORD = 'Passw0rd!';
let step = 0;
let currentPage = null;
const log = [];

(async () => {
  const browser = await chromium.launch({ slowMo: 120 });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, recordVideo: { dir: OUT, size: { width: 1440, height: 900 } } });
  const page = await context.newPage();
  currentPage = page;
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  const shot = async (name, note) => {
    step++;
    const file = `${String(step).padStart(2, '0')}-${name}.png`;
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(OUT, file) });
    log.push({ file, note });
    console.log(`${file}  ${note}`);
  };
  const signIn = async (email, password) => {
    await page.goto(`${BASE}/login`);
    await page.fill('#email', email);
    await page.fill('input[type=password]', password);
    await page.click('button[type=submit]');
    await page.waitForURL((u) => !u.pathname.startsWith('/login'));
  };
  const signOut = async () => {
    await page.click('button[aria-label="Profile menu"]');
    await page.click('text=Sign out');
    await page.waitForURL('**/login');
  };

  async function register(org, city, adminFirst, adminEmail, plan) {
    await page.goto(BASE);
    await page.click('p-button[appnav="/register"] >> nth=0');
    await page.fill('#orgName', org);
    await page.fill('#phone', '+1 555 0100');
    await page.fill('#bizEmail', `hello@${org.toLowerCase()}.example`);
    if (step < 3) await shot('wizard-step1-organization', `${org}: registration wizard, step 1 (organization)`);
    await page.click('text=Continue');
    await page.click('#country');
    await page.click('li[role=option]:has-text("United States")');
    await page.fill('#city', city); await page.fill('#addr', '100 Main Street'); await page.fill('#zip', '10001');
    await page.click('text=Continue');
    await page.fill('#fn', adminFirst); await page.fill('#ln', 'Admin'); await page.fill('#ae', adminEmail);
    await page.fill('#pw', PASSWORD); await page.fill('#pw2', PASSWORD);
    if (step < 4) await shot('wizard-step3-administrator', `${org}: step 3 (administrator account)`);
    await page.click('text=Continue');
    await page.click(`button[role=radio]:has-text("${plan}")`);
    await page.locator('label[for=terms]').click();
    if (step < 5) await shot('wizard-step4-plan-terms', `${org}: step 4 (plan selection, review, terms)`);
    await page.click('text=Submit registration');
    await page.waitForSelector('text=Check your email');
    if (step < 6) await shot('registration-submitted', `${org}: submitted, waiting for email verification`);
    await page.click('text=Verify now');
    await page.waitForSelector('text=Email verified');
    if (step < 7) await shot('email-verified', `${org}: email verified (dev shortcut for the emailed link)`);
    await page.click('text=Track registration');
    await page.waitForSelector('text=Platform review');
    if (step < 8) await shot('registration-status-under-review', `${org}: status tracking shows "Under review"`);
  }

  // 1. Landing page
  await page.goto(BASE);
  await page.waitForSelector('text=Simple plans');
  await shot('landing', 'Public SaaS landing page');
  await page.evaluate(() => document.getElementById('plans')?.scrollIntoView());
  await shot('landing-plans', 'Free / Basic / Premium plans loaded from the Tenant service');

  // 2. Two organizations register
  await register('Contoso', 'Seattle', 'Ann', 'ann@contoso.example', 'Basic');
  await register('Fabrikam', 'Boston', 'Bob', 'bob@fabrikam.example', 'Free');

  // 3. Platform administrator reviews
  await signIn('admin@producthub.local', 'Admin#12345');
  await page.waitForTimeout(1500);
  await shot('platform-dashboard', 'Platform admin dashboard: 2 registrations awaiting approval');
  await page.goto(`${BASE}/platform/approvals`);
  await page.waitForSelector('tr:has-text("Fabrikam")');
  await shot('approvals-queue', 'Tenant approval dashboard with both registrations under review');
  for (const org of ['Contoso', 'Fabrikam']) {
    await page.click(`tr:has-text("${org}") >> button:has-text("Review")`);
    await page.fill('#comment', `Verified ${org}. Welcome aboard.`);
    if (org === 'Contoso') await shot('approval-dialog', 'Review dialog: approving triggers provisioning through events');
    await page.click('text=Approve and provision');
    await page.waitForTimeout(1500);
  }
  await page.waitForTimeout(3000);
  await page.click('.p-selectbutton >> text=Approved');
  await page.waitForSelector('tr:has-text("Fabrikam") >> text=FABRIKAM-', { timeout: 20000 });
  await page.waitForSelector('tr:has-text("Contoso") >> text=CONTOSO-', { timeout: 20000 });
  await shot('approvals-active', 'Both registrations provisioned and active, each with its own tenant code');
  await page.goto(`${BASE}/platform/tenants`);
  await page.waitForSelector('tr:has-text("Fabrikam")');
  await shot('platform-tenants', 'Tenant administration: plan, users, products and status per tenant');
  await signOut();

  // 4. Contoso admin works in their tenant
  await signIn('ann@contoso.example', PASSWORD);
  await page.waitForTimeout(1200);
  await shot('contoso-dashboard-empty', 'Contoso admin signed in. The top bar shows the tenant context (Contoso code)');
  const products = [
    ['CON-ANV-01', 'Industrial Anvil', 'Hardware', 249, 12, 'Active'],
    ['CON-SUITE-01', 'Contoso Office Suite', 'Software', 99, 500, 'Active'],
    ['CON-CONS-01', 'Onboarding Consulting', 'Services', 1200, 4, 'Draft']
  ];
  for (const [sku, name, cat, price, stock, status] of products) {
    await page.goto(`${BASE}/products/new`);
    await page.fill('#sku', sku); await page.fill('#name', name);
    await page.fill('#desc', `${name} sold by Contoso.`);
    await page.click('#cat'); await page.click(`li[role=option]:has-text("${cat}")`);
    await page.click('#status'); await page.click(`li[role=option]:has-text("${status}")`);
    await page.fill('#price', String(price)); await page.fill('#stock', String(stock));
    if (sku === 'CON-ANV-01') await shot('product-create', 'Create product form (reactive form with validation)');
    await page.click('button[type=submit]');
    await page.waitForURL(/products\/[0-9a-f-]{36}$/);
  }
  const contosoProductUrl = page.url();
  await shot('product-detail', 'Product details, owned by the user who created it');
  await page.goto(`${BASE}/products`);
  await page.waitForSelector('text=Industrial Anvil');
  await shot('contoso-products', 'Contoso product list: 3 products');
  await page.fill('input[aria-label="Search products"]', 'suite');
  await page.waitForTimeout(1200);
  await shot('product-search', 'Server-side search and filtering');
  await page.goto(`${BASE}/tenant/users`);
  await page.click('text=Add user');
  await page.fill('#uemail', 'carl@contoso.example'); await page.fill('#uname', 'Carl Contoso'); await page.fill('#upw', PASSWORD);
  await page.click('text=Create user');
  await page.waitForSelector('text=carl@contoso.example');
  await shot('contoso-users', 'Tenant user management with roles and permissions');
  await page.goto(`${BASE}/tenant/dashboard`);
  await page.waitForTimeout(1500);
  await shot('contoso-dashboard', 'Tenant dashboard: KPIs, charts and plan usage');
  await signOut();

  // 5. Fabrikam admin: completely separate data
  await signIn('bob@fabrikam.example', PASSWORD);
  await page.goto(`${BASE}/products`);
  await page.waitForSelector('text=No products found');
  await shot('fabrikam-products-empty', 'ISOLATION: Fabrikam sees none of Contoso\'s products');
  await page.goto(contosoProductUrl);
  await page.waitForURL('**/products');
  await shot('fabrikam-direct-url-blocked', 'ISOLATION: opening a Contoso product URL directly returns "not found"');
  await page.goto(`${BASE}/products/new`);
  await page.fill('#sku', 'FAB-WID-01'); await page.fill('#name', 'Fabrikam Widget');
  await page.click('#cat'); await page.click('li[role=option]:has-text("Hardware")');
  await page.click('#status'); await page.click('li[role=option]:has-text("Active")');
  await page.fill('#price', '15'); await page.fill('#stock', '300');
  await page.click('button[type=submit]');
  await page.waitForURL(/products\/[0-9a-f-]{36}$/);
  await page.goto(`${BASE}/tenant/users`);
  await page.waitForSelector('text=bob@fabrikam.example');
  await shot('fabrikam-users', 'ISOLATION: Fabrikam\'s user list contains only Fabrikam users');
  await page.goto(`${BASE}/tenant/subscription`);
  await page.waitForSelector('text=Available plans');
  await shot('fabrikam-subscription-free', 'Subscription management: Fabrikam is on the Free plan');
  await page.click('button:has-text("Switch to Premium")');
  await page.click('.p-confirmdialog button:has-text("Activate plan")');
  await page.waitForSelector('text=Premium plan is active');
  await page.waitForTimeout(1200);
  await shot('fabrikam-subscription-premium', 'Simulated subscription activation: upgraded to Premium');
  await page.goto(`${BASE}/tenant/settings`);
  await page.waitForTimeout(800);
  await shot('fabrikam-settings', 'Tenant-specific settings');
  await page.click('button[aria-label="Switch to dark theme"]');
  await page.goto(`${BASE}/tenant/dashboard`);
  await page.waitForTimeout(1500);
  await shot('fabrikam-dashboard-dark', 'Dark theme; dashboard shows only Fabrikam data');
  await page.click('button[aria-label="Switch to light theme"]');
  await signOut();

  // 6. Platform admin suspends Contoso, then reviews the audit trail
  await signIn('admin@producthub.local', 'Admin#12345');
  await page.goto(`${BASE}/platform/tenants`);
  await page.click('tr:has-text("Contoso") >> button:has-text("Suspend")');
  await page.fill('#reason', 'Demo: suspended for an overdue invoice');
  await page.click('button:has-text("Suspend tenant")');
  await page.waitForTimeout(1500);
  await shot('platform-contoso-suspended', 'Tenant suspension by the platform admin');
  await page.goto(`${BASE}/platform/audit`);
  await page.waitForTimeout(1500);
  await shot('platform-audit', 'Platform audit history across the whole lifecycle');
  await signOut();

  await page.waitForTimeout(2500);
  await page.fill('#email', 'ann@contoso.example');
  await page.fill('input[type=password]', PASSWORD);
  await page.click('button[type=submit]');
  await page.waitForSelector('text=Tenant is Suspended');
  await shot('contoso-login-blocked', 'Suspended tenant: Contoso users can no longer sign in');

  const video = page.video();
  await context.close();
  await browser.close();
  if (video) fs.renameSync(await video.path(), path.join(OUT, 'demo-walkthrough.webm'));

  fs.writeFileSync(path.join(OUT, 'README.md'),
    '# Demo walkthrough\n\nGenerated by `scripts/demo/demo-walkthrough.js`. Full recording: [demo-walkthrough.webm](demo-walkthrough.webm)\n\n' +
    log.map((l) => `### ${l.file.slice(0, 2)}. ${l.note}\n![${l.note}](${l.file})\n`).join('\n'));
  console.log(errors.length ? `PAGE ERRORS: ${errors.join(' | ')}` : 'No page errors.');
})().catch(async (e) => {
  console.error('DEMO FAILED:', e.message);
  if (currentPage) await currentPage.screenshot({ path: path.join(OUT, 'zz-failure.png') }).catch(() => {});
  process.exit(1);
});




