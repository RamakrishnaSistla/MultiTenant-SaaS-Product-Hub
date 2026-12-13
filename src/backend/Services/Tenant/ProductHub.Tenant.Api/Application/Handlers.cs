using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using ProductHub.BuildingBlocks.Domain;
using ProductHub.BuildingBlocks.Infrastructure;
using ProductHub.BuildingBlocks.Messaging;
using ProductHub.Tenant.Api.Domain;
using ProductHub.Tenant.Api.Infrastructure;
using TenantEntity = ProductHub.Tenant.Api.Domain.Tenant;

namespace ProductHub.Tenant.Api.Application;

public static class Tokens
{
    public static string NewToken() => Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)).Replace('+', '-').Replace('/', '_').TrimEnd('=');
    public static string Hash(string token) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));
}

public static class TenantCodes
{
    public static string Generate(string name)
    {
        var slug = new string(name.ToUpperInvariant().Where(char.IsLetterOrDigit).Take(8).ToArray());
        if (slug.Length == 0) slug = "TENANT";
        return $"{slug}-{Convert.ToHexString(RandomNumberGenerator.GetBytes(2))}";
    }
}

/// <summary>Platform admin approved the registration -> create the tenant, its configuration and subscription.</summary>
public class RegistrationApprovedHandler(TenantDbContext db) : IEventHandler<TenantRegistrationApproved>
{
    public async Task HandleAsync(TenantRegistrationApproved m, EventEnvelope env, CancellationToken ct)
    {
        var reg = await db.Registrations.FirstOrDefaultAsync(r => r.Id == m.RegistrationId, ct) ?? throw new InvalidOperationException($"Registration {m.RegistrationId} not found");
        if (reg.Status != RegistrationStatus.UnderReview) return; // already handled

        var plan = await db.Plans.FirstOrDefaultAsync(p => p.Code == reg.PlanCode, ct) ?? await db.Plans.FirstAsync(p => p.Code == "free", ct);

        string code;
        do { code = TenantCodes.Generate(reg.OrganizationName); } while (await db.Tenants.AnyAsync(t => t.Code == code, ct));

        var tenant = new TenantEntity
        {
            Code = code, Name = reg.OrganizationName, OrganizationType = reg.OrganizationType, Country = reg.Country,
            ContactEmail = reg.BusinessEmail, AdminEmail = reg.AdminEmail, Status = TenantStatuses.Provisioning, RegistrationId = reg.Id
        };
        db.Tenants.Add(tenant);
        db.Configurations.Add(new TenantConfiguration { TenantId = tenant.Id, DisplayName = reg.OrganizationName, SupportEmail = reg.BusinessEmail });
        db.Subscriptions.Add(new TenantSubscription { TenantId = tenant.Id, PlanId = plan.Id, PlanCode = plan.Code, StartedAt = DateTime.UtcNow });

        reg.Status = RegistrationStatus.Approved;
        reg.DecisionBy = m.ApprovedBy; reg.DecidedAt = DateTime.UtcNow; reg.DecisionComment = m.Comment;
        reg.TenantId = tenant.Id; reg.TenantCode = code;

        db.Audit("Tenant.Provisioned", nameof(TenantEntity), tenant.Id.ToString(), $"Tenant {code} provisioned from registration {reg.Id}", tenant.Id);
        db.Publish(new TenantProvisioningCompleted(tenant.Id, code, tenant.Name, reg.Id, reg.AdminEmail, $"{reg.AdminFirstName} {reg.AdminLastName}",
            reg.AdminPasswordHash, plan.Code, plan.MaxProducts, plan.MaxUsers, plan.Features), tenant.Id);
        await db.SaveChangesAsync(ct);
    }
}

public class RegistrationRejectedHandler(TenantDbContext db, IEmailSender email) : IEventHandler<TenantRegistrationRejected>
{
    public async Task HandleAsync(TenantRegistrationRejected m, EventEnvelope env, CancellationToken ct)
    {
        var reg = await db.Registrations.FirstOrDefaultAsync(r => r.Id == m.RegistrationId, ct) ?? throw new InvalidOperationException("Registration not found");
        if (reg.Status != RegistrationStatus.UnderReview) return;
        reg.Status = RegistrationStatus.Rejected; reg.RejectionReason = m.Reason; reg.DecisionBy = m.RejectedBy; reg.DecidedAt = DateTime.UtcNow;
        db.Audit("Registration.Rejected", nameof(TenantRegistration), reg.Id.ToString(), m.Reason);
        await db.SaveChangesAsync(ct);
        await email.SendAsync(reg.AdminEmail, "Your registration was not approved", $"Hello {reg.AdminFirstName},\n\nUnfortunately your registration for {reg.OrganizationName} was rejected.\nReason: {m.Reason}", ct);
    }
}

/// <summary>Identity created the tenant admin -> activate the tenant and tell everyone.</summary>
public class TenantAdminAssociatedHandler(TenantDbContext db, IEmailSender email, IConfiguration config) : IEventHandler<TenantAdminAssociated>
{
    public async Task HandleAsync(TenantAdminAssociated m, EventEnvelope env, CancellationToken ct)
    {
        var tenant = await db.Tenants.FirstOrDefaultAsync(t => t.Id == m.TenantId, ct) ?? throw new InvalidOperationException("Tenant not found");
        if (tenant.Status != TenantStatuses.Provisioning) return;
        var sub = await db.Subscriptions.Include(s => s.Plan).FirstAsync(s => s.TenantId == tenant.Id && s.IsCurrent, ct);

        tenant.Status = TenantStatuses.Active; tenant.ActivatedAt = DateTime.UtcNow;
        var reg = await db.Registrations.FirstOrDefaultAsync(r => r.Id == tenant.RegistrationId, ct);
        if (reg is not null) reg.Status = RegistrationStatus.Completed;

        db.Audit("Tenant.Activated", nameof(TenantEntity), tenant.Id.ToString(), "Tenant administrator associated; tenant activated.", tenant.Id);
        db.Publish(new TenantActivated(tenant.Id, tenant.Code, tenant.Name, sub.PlanCode, sub.Plan.MaxProducts, sub.Plan.MaxUsers, sub.Plan.Features), tenant.Id);
        await db.SaveChangesAsync(ct);
        await email.SendAsync(tenant.AdminEmail, $"{tenant.Name} is now active",
            $"Your tenant {tenant.Code} is active. Sign in at {config["Web:BaseUrl"]}/login", ct);
    }
}
