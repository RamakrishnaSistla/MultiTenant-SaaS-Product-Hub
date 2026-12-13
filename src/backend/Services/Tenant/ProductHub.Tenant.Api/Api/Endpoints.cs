using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using ProductHub.BuildingBlocks.Domain;
using ProductHub.BuildingBlocks.Infrastructure;
using ProductHub.BuildingBlocks.Messaging;
using ProductHub.BuildingBlocks.Security;
using ProductHub.BuildingBlocks.Tenancy;
using ProductHub.BuildingBlocks.Web;
using ProductHub.Tenant.Api.Application;
using ProductHub.Tenant.Api.Domain;
using ProductHub.Tenant.Api.Infrastructure;
using TenantEntity = ProductHub.Tenant.Api.Domain.Tenant;

namespace ProductHub.Tenant.Api.Api;

public static class PublicEndpoints
{
    static PlanDto ToDto(SubscriptionPlan p) => new(p.Id, p.Code, p.Name, p.Description, p.MonthlyPrice, p.MaxUsers, p.MaxProducts,
        p.Features.Split(',', StringSplitOptions.RemoveEmptyEntries), p.IsActive, p.SortOrder);
    public static PlanDto Dto(SubscriptionPlan p) => ToDto(p);

    public static void Map(RouteGroupBuilder g)
    {
        g.MapGet("/plans", async (TenantDbContext db) =>
            (await db.Plans.Where(p => p.IsActive).OrderBy(p => p.SortOrder).ToListAsync()).Select(ToDto))
            .WithTags("Public").AllowAnonymous();

        // Step 1: submit the registration. Tenant id does not exist yet; nothing here is tenant scoped.
        g.MapPost("/registrations", async (RegisterTenantRequest r, TenantDbContext db, IEmailSender email, IConfiguration config) =>
        {
            if (!await db.Plans.AnyAsync(p => p.Code == r.PlanCode && p.IsActive)) throw AppException.Rule("Unknown subscription plan.");
            if (await db.Registrations.AnyAsync(x => x.AdminEmail == r.AdminEmail && x.Status != RegistrationStatus.Rejected))
                throw AppException.Conflict("A registration for this administrator email already exists.");

            var token = Tokens.NewToken();
            var reg = new TenantRegistration
            {
                OrganizationName = r.OrganizationName.Trim(), OrganizationType = r.OrganizationType, BusinessEmail = r.BusinessEmail.Trim().ToLowerInvariant(),
                Phone = r.Phone, Country = r.Country, AddressLine = r.AddressLine, City = r.City, PostalCode = r.PostalCode,
                AdminFirstName = r.AdminFirstName.Trim(), AdminLastName = r.AdminLastName.Trim(), AdminEmail = r.AdminEmail.Trim().ToLowerInvariant(),
                AdminPasswordHash = new PasswordHasher<object>().HashPassword(new object(), r.AdminPassword),
                PlanCode = r.PlanCode, TermsAcceptedAt = DateTime.UtcNow,
                VerificationTokenHash = Tokens.Hash(token), VerificationExpiresAt = DateTime.UtcNow.AddHours(24)
            };
            db.Registrations.Add(reg);
            db.Audit("Registration.Created", nameof(TenantRegistration), reg.Id.ToString(), reg.OrganizationName);
            await db.SaveChangesAsync();

            var link = $"{config["Web:BaseUrl"]}/verify-email?registrationId={reg.Id}&token={token}";
            await email.SendAsync(reg.AdminEmail, "Verify your email", $"Hello {reg.AdminFirstName}, confirm your registration: {link}");
            // Development convenience only: lets the UI and tests complete verification without a mailbox.
            return Results.Created($"/api/tenant/registrations/{reg.Id}/status",
                new { registrationId = reg.Id, status = reg.Status, devVerificationToken = config.GetValue<bool>("Dev:ExposeVerificationToken") ? token : null });
        }).WithValidation<RegisterTenantRequest>().WithTags("Public").AllowAnonymous();

        // Step 2: email verification moves the registration into the approval workflow.
        g.MapPost("/registrations/verify", async (VerifyEmailRequest r, TenantDbContext db) =>
        {
            var reg = await db.Registrations.FirstOrDefaultAsync(x => x.Id == r.RegistrationId) ?? throw AppException.NotFound("Registration");
            if (reg.Status != RegistrationStatus.PendingEmailVerification) return Results.Ok(new { status = reg.Status });
            if (reg.VerificationExpiresAt < DateTime.UtcNow) throw AppException.Rule("The verification link has expired.");
            if (!string.Equals(reg.VerificationTokenHash, Tokens.Hash(r.Token), StringComparison.Ordinal)) throw AppException.Rule("Invalid verification token.");

            reg.Status = RegistrationStatus.UnderReview; reg.EmailVerifiedAt = DateTime.UtcNow;
            db.Audit("Registration.EmailVerified", nameof(TenantRegistration), reg.Id.ToString());
            db.Publish(new TenantRegistrationSubmitted(reg.Id, reg.OrganizationName, reg.OrganizationType, reg.BusinessEmail, reg.Country,
                $"{reg.AdminFirstName} {reg.AdminLastName}", reg.AdminEmail, reg.PlanCode));
            await db.SaveChangesAsync();
            return Results.Ok(new { status = reg.Status });
        }).WithValidation<VerifyEmailRequest>().WithTags("Public").AllowAnonymous();

        g.MapPost("/registrations/{id:guid}/resend-verification", async (Guid id, TenantDbContext db, IEmailSender email, IConfiguration config) =>
        {
            var reg = await db.Registrations.FirstOrDefaultAsync(x => x.Id == id);
            if (reg is { Status: RegistrationStatus.PendingEmailVerification })
            {
                var token = Tokens.NewToken();
                reg.VerificationTokenHash = Tokens.Hash(token); reg.VerificationExpiresAt = DateTime.UtcNow.AddHours(24);
                await db.SaveChangesAsync();
                await email.SendAsync(reg.AdminEmail, "Verify your email", $"{config["Web:BaseUrl"]}/verify-email?registrationId={reg.Id}&token={token}");
                return Results.Ok(new { devVerificationToken = config.GetValue<bool>("Dev:ExposeVerificationToken") ? token : null });
            }
            return Results.Ok(new { }); // never reveal whether a registration exists
        }).WithTags("Public").AllowAnonymous();

        // Registration status tracking. The unguessable registration id is the tracking reference.
        g.MapGet("/registrations/{id:guid}/status", async (Guid id, TenantDbContext db) =>
        {
            var r = await db.Registrations.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id) ?? throw AppException.NotFound("Registration");
            return new
            {
                r.Id, r.OrganizationName, r.Status, r.PlanCode, r.RejectionReason, r.TenantCode,
                submittedAt = r.CreatedAt, r.EmailVerifiedAt, r.DecidedAt,
                steps = new[]
                {
                    new { name = "Registration submitted", done = true },
                    new { name = "Email verified", done = r.EmailVerifiedAt != null },
                    new { name = "Platform review", done = r.DecidedAt != null || r.Status is RegistrationStatus.Approved or RegistrationStatus.Completed or RegistrationStatus.Rejected },
                    new { name = "Tenant provisioned and active", done = r.Status == RegistrationStatus.Completed }
                }
            };
        }).WithTags("Public").AllowAnonymous();
    }
}

public static class AdminEndpoints
{
    public static void Map(RouteGroupBuilder root)
    {
        var g = root.MapGroup("/admin").RequireAuthorization(Policies.PlatformAdmin).WithTags("Platform administration");

        g.MapGet("/dashboard", async (TenantDbContext db) =>
        {
            var tenants = await db.Tenants.GroupBy(t => t.Status).Select(x => new { status = x.Key, count = x.Count() }).ToListAsync();
            var regs = await db.Registrations.GroupBy(t => t.Status).Select(x => new { status = x.Key, count = x.Count() }).ToListAsync();
            var plans = await db.Subscriptions.Where(s => s.IsCurrent).GroupBy(s => s.PlanCode).Select(x => new { plan = x.Key, count = x.Count() }).ToListAsync();
            var since = DateTime.UtcNow.AddMonths(-5); since = new DateTime(since.Year, since.Month, 1);
            var perMonth = (await db.Registrations.Where(r => r.CreatedAt >= since).Select(r => r.CreatedAt).ToListAsync())
                .GroupBy(d => $"{d:yyyy-MM}").Select(x => new { month = x.Key, count = x.Count() }).OrderBy(x => x.month).ToList();
            return new { tenants, registrations = regs, plans, registrationsPerMonth = perMonth };
        });

        g.MapGet("/registrations", async (string? status, TenantDbContext db) =>
        {
            var q = db.Registrations.AsNoTracking();
            if (!string.IsNullOrEmpty(status)) q = q.Where(r => r.Status == status);
            return await q.OrderByDescending(r => r.CreatedAt).Take(200).Select(r => new
            {
                r.Id, r.OrganizationName, r.OrganizationType, r.BusinessEmail, r.Country, r.AdminEmail, adminName = r.AdminFirstName + " " + r.AdminLastName,
                r.PlanCode, r.Status, r.RejectionReason, r.TenantCode, submittedAt = r.CreatedAt, r.EmailVerifiedAt, r.DecidedAt, r.DecisionBy
            }).ToListAsync();
        });

        g.MapGet("/tenants", async (string? search, string? status, int? page, int? pageSize, TenantDbContext db) =>
        {
            var q = db.Tenants.AsNoTracking().AsQueryable();
            if (!string.IsNullOrWhiteSpace(search)) q = q.Where(t => t.Name.Contains(search) || t.Code.Contains(search) || t.AdminEmail.Contains(search));
            if (!string.IsNullOrEmpty(status)) q = q.Where(t => t.Status == status);
            var total = await q.CountAsync();
            var ps = Math.Clamp(pageSize ?? 20, 1, 100);
            var items = await q.OrderBy(t => t.Name).Page(page ?? 1, ps).Select(t => new
            {
                t.Id, t.Code, t.Name, t.OrganizationType, t.Country, t.AdminEmail, t.Status, t.ActivatedAt, t.SuspensionReason, createdAt = t.CreatedAt,
                planCode = db.Subscriptions.Where(s => s.TenantId == t.Id && s.IsCurrent).Select(s => s.PlanCode).FirstOrDefault()
            }).ToListAsync();
            return new { items, total, page = page ?? 1, pageSize = ps };
        });

        g.MapGet("/tenants/{id:guid}", async (Guid id, TenantDbContext db) =>
        {
            var t = await db.Tenants.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id) ?? throw AppException.NotFound("Tenant");
            var cfg = await db.Configurations.AsNoTracking().FirstOrDefaultAsync(c => c.TenantId == id);
            var sub = await db.Subscriptions.AsNoTracking().Include(s => s.Plan).FirstOrDefaultAsync(s => s.TenantId == id && s.IsCurrent);
            return new { tenant = t, configuration = cfg, subscription = sub is null ? null : new { sub.PlanCode, planName = sub.Plan.Name, sub.Status, sub.StartedAt } };
        });

        g.MapPost("/tenants/{id:guid}/suspend", async (Guid id, SuspendRequest r, TenantDbContext db) =>
        {
            var t = await db.Tenants.FirstOrDefaultAsync(x => x.Id == id) ?? throw AppException.NotFound("Tenant");
            if (t.Status != TenantStatuses.Active) throw AppException.Rule("Only active tenants can be suspended.");
            t.Status = TenantStatuses.Suspended; t.SuspensionReason = r.Reason;
            db.Audit("Tenant.Suspended", nameof(TenantEntity), id.ToString(), r.Reason, id);
            db.Publish(new TenantStatusChanged(id, t.Status), id);
            await db.SaveChangesAsync();
            return Results.Ok(new { t.Id, t.Status });
        }).WithValidation<SuspendRequest>();

        g.MapPost("/tenants/{id:guid}/activate", async (Guid id, TenantDbContext db) =>
        {
            var t = await db.Tenants.FirstOrDefaultAsync(x => x.Id == id) ?? throw AppException.NotFound("Tenant");
            if (t.Status != TenantStatuses.Suspended) throw AppException.Rule("Only suspended tenants can be re-activated.");
            t.Status = TenantStatuses.Active; t.SuspensionReason = null;
            db.Audit("Tenant.Reactivated", nameof(TenantEntity), id.ToString(), null, id);
            db.Publish(new TenantStatusChanged(id, t.Status), id);
            await db.SaveChangesAsync();
            return Results.Ok(new { t.Id, t.Status });
        });

        g.MapGet("/plans", async (TenantDbContext db) =>
            (await db.Plans.OrderBy(p => p.SortOrder).ToListAsync()).Select(PublicEndpoints.Dto));

        g.MapPost("/plans", async (PlanRequest r, TenantDbContext db) =>
        {
            if (await db.Plans.AnyAsync(p => p.Code == r.Code)) throw AppException.Conflict("Plan code already exists.");
            var p = new SubscriptionPlan { Code = r.Code, Name = r.Name, Description = r.Description, MonthlyPrice = r.MonthlyPrice, MaxUsers = r.MaxUsers, MaxProducts = r.MaxProducts, Features = r.Features ?? "", IsActive = r.IsActive, SortOrder = r.SortOrder };
            db.Plans.Add(p);
            db.Audit("Plan.Created", nameof(SubscriptionPlan), p.Id.ToString(), r.Code);
            await db.SaveChangesAsync();
            return Results.Created($"/api/tenant/admin/plans/{p.Id}", PublicEndpoints.Dto(p));
        }).WithValidation<PlanRequest>();

        g.MapPut("/plans/{id:guid}", async (Guid id, PlanRequest r, TenantDbContext db) =>
        {
            var p = await db.Plans.FirstOrDefaultAsync(x => x.Id == id) ?? throw AppException.NotFound("Plan");
            (p.Name, p.Description, p.MonthlyPrice, p.MaxUsers, p.MaxProducts, p.Features, p.IsActive, p.SortOrder) =
                (r.Name, r.Description, r.MonthlyPrice, r.MaxUsers, r.MaxProducts, r.Features ?? "", r.IsActive, r.SortOrder);
            db.Audit("Plan.Updated", nameof(SubscriptionPlan), p.Id.ToString(), p.Code);
            await db.SaveChangesAsync();
            return PublicEndpoints.Dto(p);
        }).WithValidation<PlanRequest>();

        g.MapGet("/audit", async (Guid? tenantId, int? page, TenantDbContext db) =>
        {
            var q = db.AuditLogs.AsNoTracking().AsQueryable();
            if (tenantId is { } t) q = q.Where(a => a.TenantId == t);
            var total = await q.CountAsync();
            var items = await q.OrderByDescending(a => a.CreatedAt).Page(page ?? 1, 50).ToListAsync();
            return new { items, total, page = page ?? 1, pageSize = 50 };
        });
    }
}

public static class TenantSelfEndpoints
{
    public static void Map(RouteGroupBuilder root)
    {
        // Everything here derives the tenant from the caller's token. There is no tenantId parameter anywhere.
        var g = root.MapGroup("/me").RequireAuthorization(Policies.TenantMember).WithTags("Tenant");

        g.MapGet("", async (ITenantContext ctx, TenantDbContext db) =>
        {
            var id = ctx.RequireTenantId();
            var t = await db.Tenants.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id) ?? throw AppException.NotFound("Tenant");
            var cfg = await db.Configurations.AsNoTracking().FirstOrDefaultAsync();
            var sub = await db.Subscriptions.AsNoTracking().Include(s => s.Plan).FirstOrDefaultAsync(s => s.IsCurrent);
            return new
            {
                t.Id, t.Code, t.Name, t.OrganizationType, t.Country, t.Status, t.ActivatedAt,
                configuration = cfg,
                subscription = sub is null ? null : new { sub.PlanCode, planName = sub.Plan.Name, sub.Status, sub.StartedAt, sub.Plan.MaxUsers, sub.Plan.MaxProducts, features = sub.Plan.Features.Split(',', StringSplitOptions.RemoveEmptyEntries), price = sub.Plan.MonthlyPrice }
            };
        });

        g.MapPut("/settings", async (UpdateSettingsRequest r, TenantDbContext db) =>
        {
            var cfg = await db.Configurations.FirstOrDefaultAsync() ?? throw AppException.NotFound("Tenant configuration");
            (cfg.DisplayName, cfg.TimeZone, cfg.Locale, cfg.PrimaryColor, cfg.SupportEmail, cfg.AllowUserInvitations, cfg.Currency) =
                (r.DisplayName, r.TimeZone, r.Locale, r.PrimaryColor, r.SupportEmail ?? "", r.AllowUserInvitations, r.Currency);
            db.Audit("Settings.Updated", nameof(TenantConfiguration), cfg.Id.ToString());
            await db.SaveChangesAsync();
            return cfg;
        }).RequirePermission(Permissions.SettingsManage).WithValidation<UpdateSettingsRequest>();

        // Simulated subscription activation: no payment processing in this prototype.
        g.MapPost("/subscription", async (ChangePlanRequest r, ITenantContext ctx, TenantDbContext db) =>
        {
            var tenantId = ctx.RequireTenantId();
            var plan = await db.Plans.FirstOrDefaultAsync(p => p.Code == r.PlanCode && p.IsActive) ?? throw AppException.NotFound("Plan");
            var current = await db.Subscriptions.FirstAsync(s => s.IsCurrent);
            if (current.PlanCode == plan.Code) throw AppException.Conflict("Already subscribed to this plan.");
            current.IsCurrent = false; current.Status = "Replaced"; current.EndedAt = DateTime.UtcNow;
            db.Subscriptions.Add(new TenantSubscription { TenantId = tenantId, PlanId = plan.Id, PlanCode = plan.Code, StartedAt = DateTime.UtcNow });
            db.Audit("Subscription.Changed", nameof(TenantSubscription), tenantId.ToString(), $"{current.PlanCode} -> {plan.Code}");
            db.Publish(new TenantSubscriptionChanged(tenantId, plan.Code, plan.MaxProducts, plan.MaxUsers, plan.Features), tenantId);
            await db.SaveChangesAsync();
            return Results.Ok(new { plan.Code, plan.Name, status = "Active" });
        }).RequirePermission(Permissions.SubscriptionManage).WithValidation<ChangePlanRequest>();

        g.MapGet("/subscription/history", async (TenantDbContext db) =>
            await db.Subscriptions.AsNoTracking().OrderByDescending(s => s.StartedAt).Select(s => new { s.PlanCode, planName = s.Plan.Name, s.Status, s.StartedAt, s.EndedAt }).ToListAsync());

        g.MapGet("/audit", async (int? page, ITenantContext ctx, TenantDbContext db) =>
        {
            var q = db.AuditLogs.AsNoTracking();   // global query filter limits this to the caller's tenant
            var total = await q.CountAsync();
            var items = await q.OrderByDescending(a => a.CreatedAt).Page(page ?? 1, 50).ToListAsync();
            return new { items, total, page = page ?? 1, pageSize = 50 };
        }).RequirePermission(Permissions.AuditRead);
    }
}
