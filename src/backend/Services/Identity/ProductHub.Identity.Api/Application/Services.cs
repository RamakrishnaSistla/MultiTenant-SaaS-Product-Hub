using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using ProductHub.BuildingBlocks.Domain;
using ProductHub.BuildingBlocks.Messaging;
using ProductHub.BuildingBlocks.Security;
using ProductHub.Identity.Api.Domain;
using ProductHub.Identity.Api.Infrastructure;

namespace ProductHub.Identity.Api.Application;

/// <summary>Server-side membership lookup: turns a user into role, tenant and permissions. The only place tenant identity is decided.</summary>
public class DbMembershipResolver(IdentityDbContext db) : IMembershipResolver
{
    public async Task<Membership?> ResolveAsync(string externalId, string? email, CancellationToken ct)
    {
        var norm = email?.Trim().ToLowerInvariant();
        var user = await db.Users.FirstOrDefaultAsync(u => u.ExternalId == externalId, ct)
                   ?? (norm is null ? null : await db.Users.FirstOrDefaultAsync(u => u.Email == norm, ct));
        if (user is null || !user.IsActive) return null;
        if (user.ExternalId is null) { user.ExternalId = externalId; await db.SaveChangesAsync(ct); }
        return await BuildAsync(user, ct);
    }

    public async Task<Membership?> BuildAsync(User user, CancellationToken ct)
    {
        if (user.IsPlatformAdmin)
        {
            var perms = await PermissionsAsync(Roles.PlatformAdmin, ct);
            return new Membership(user.Id, user.Email, user.DisplayName, Roles.PlatformAdmin, null, null, perms);
        }
        // Membership lookup is the authority that DECIDES the tenant, so it must run before a tenant context exists.
        var tu = await db.TenantUsers.IgnoreQueryFilters().Include(t => t.Role).FirstOrDefaultAsync(t => t.UserId == user.Id && t.IsActive, ct);
        if (tu is null) return null;
        var proj = await db.TenantProjections.FirstOrDefaultAsync(p => p.TenantId == tu.TenantId, ct);
        return new Membership(user.Id, user.Email, user.DisplayName, tu.Role.Name, tu.TenantId, proj?.Code, await PermissionsAsync(tu.Role.Name, ct));
    }

    private async Task<string[]> PermissionsAsync(string role, CancellationToken ct) =>
        await db.Roles.Where(r => r.Name == role).SelectMany(r => r.Permissions).Select(rp => rp.Permission.Code).ToArrayAsync(ct);
}

/// <summary>TenantProvisioningCompleted -> create the tenant administrator and associate them with the tenant.</summary>
public class ProvisioningHandler(IdentityDbContext db) : IEventHandler<TenantProvisioningCompleted>
{
    public async Task HandleAsync(TenantProvisioningCompleted m, EventEnvelope env, CancellationToken ct)
    {
        var proj = await db.TenantProjections.FirstOrDefaultAsync(p => p.TenantId == m.TenantId, ct);
        if (proj is null) db.TenantProjections.Add(proj = new TenantProjection { TenantId = m.TenantId });
        (proj.Code, proj.Name, proj.Status, proj.PlanCode, proj.MaxProducts, proj.MaxUsers, proj.Features, proj.UpdatedAt) =
            (m.TenantCode, m.TenantName, TenantStatuses.Provisioning, m.PlanCode, m.MaxProducts, m.MaxUsers, m.Features, DateTime.UtcNow);

        var email = m.AdminEmail.Trim().ToLowerInvariant();
        var user = await db.Users.FirstOrDefaultAsync(u => u.Email == email, ct);
        if (user is not null && await db.TenantUsers.AnyAsync(t => t.UserId == user.Id, ct))
            throw new InvalidOperationException($"User {email} already belongs to a tenant.");
        user ??= db.Users.Add(new User { Email = email, DisplayName = m.AdminName, PasswordHash = m.AdminPasswordHash }).Entity;

        var role = await db.Roles.FirstAsync(r => r.Name == Roles.TenantAdmin, ct);
        db.TenantUsers.Add(new TenantUser { TenantId = m.TenantId, UserId = user.Id, RoleId = role.Id });
        db.Audit("TenantAdmin.Created", nameof(User), user.Id.ToString(), email, m.TenantId);
        db.Publish(new TenantAdminAssociated(m.TenantId, user.Id, email), m.TenantId);
        await db.SaveChangesAsync(ct);
    }
}


