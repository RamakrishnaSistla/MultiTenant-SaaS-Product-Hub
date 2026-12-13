using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using ProductHub.BuildingBlocks.Domain;
using ProductHub.BuildingBlocks.Security;
using ProductHub.BuildingBlocks.Tenancy;
using ProductHub.BuildingBlocks.Web;
using ProductHub.Identity.Api.Application;
using ProductHub.Identity.Api.Domain;
using ProductHub.Identity.Api.Infrastructure;

namespace ProductHub.Identity.Api.Api;

public static class Endpoints
{
    public static void Map(WebApplication app)
    {
        var g = app.MapGroup("/api/identity");
        var hasher = new PasswordHasher<object>();

        // ---- Authentication ----
        g.MapGet("/auth/config", (IConfiguration c) => new
        {
            mode = c["Auth:Mode"] ?? "Dev",
            entra = new { tenantId = c["Auth:Entra:TenantId"], clientId = c["Auth:Entra:SpaClientId"], apiScope = c["Auth:Entra:ApiScope"] }
        }).WithTags("Authentication").AllowAnonymous();

        // Dev-mode sign-in. With Entra ID the SPA signs in via OIDC and this endpoint is disabled.
        g.MapPost("/auth/login", async (LoginRequest r, IdentityDbContext db, DbMembershipResolver resolver, DevTokenIssuer issuer, IConfiguration c) =>
        {
            if (!string.Equals(c["Auth:Mode"] ?? "Dev", "Dev", StringComparison.OrdinalIgnoreCase)) return Results.NotFound();
            var email = r.Email.Trim().ToLowerInvariant();
            var user = await db.Users.FirstOrDefaultAsync(u => u.Email == email);
            if (user?.PasswordHash is null || !user.IsActive ||
                hasher.VerifyHashedPassword(new object(), user.PasswordHash, r.Password) == PasswordVerificationResult.Failed)
                return Results.Problem(statusCode: 401, title: "Invalid credentials", detail: "Email or password is incorrect.");

            var m = await resolver.BuildAsync(user, default);
            if (m is null) return Results.Problem(statusCode: 403, title: "No membership", detail: "This account is not associated with an active tenant.");
            if (m.TenantId is { } tid)
            {
                var proj = await db.TenantProjections.FirstOrDefaultAsync(p => p.TenantId == tid);
                if (proj is null || proj.Status != TenantStatuses.Active)
                    return Results.Problem(statusCode: 403, title: "Tenant unavailable", detail: $"Tenant is {proj?.Status ?? "not active"}.");
            }
            user.LastLoginAt = DateTime.UtcNow;
            await db.SaveChangesAsync();
            var (token, exp) = issuer.Issue(m);
            return Results.Ok(new { accessToken = token, expiresAt = exp, user = ToProfile(m) });
        }).WithValidation<LoginRequest>().WithTags("Authentication").AllowAnonymous();

        g.MapGet("/me", async (ITenantContext ctx, IdentityDbContext db, DbMembershipResolver resolver) =>
        {
            var user = await db.Users.FirstOrDefaultAsync(u => u.Id == ctx.UserId) ?? throw AppException.NotFound("User");
            var m = await resolver.BuildAsync(user, default) ?? throw AppException.Forbidden("No membership.");
            return ToProfile(m);
        }).RequireAuthorization().WithTags("Authentication");

        // ---- Tenant user management (tenant admin) ----
        var users = g.MapGroup("/users").RequireAuthorization(Policies.TenantAdmin).WithTags("Users");

        users.MapGet("", async (IdentityDbContext db) =>
            await db.TenantUsers.AsNoTracking().OrderBy(t => t.User.DisplayName)   // query filter => caller's tenant only
                .Select(t => new { t.User.Id, t.User.Email, t.User.DisplayName, role = t.Role.Name, t.IsActive, t.User.LastLoginAt, createdAt = t.CreatedAt }).ToListAsync())
            .RequirePermission(Permissions.UsersManage);

        users.MapPost("", async (CreateUserRequest r, ITenantContext ctx, IdentityDbContext db) =>
        {
            var tenantId = ctx.RequireTenantId();
            var proj = await db.TenantProjections.FirstOrDefaultAsync(p => p.TenantId == tenantId) ?? throw AppException.Rule("Tenant is not provisioned.");
            if (proj.Status != TenantStatuses.Active) throw AppException.Forbidden("Tenant is not active.");
            var count = await db.TenantUsers.CountAsync();
            if (count >= proj.MaxUsers) throw AppException.Rule($"Your {proj.PlanCode} plan allows up to {proj.MaxUsers} users. Upgrade to add more.");

            var email = r.Email.Trim().ToLowerInvariant();
            if (await db.Users.AnyAsync(u => u.Email == email)) throw AppException.Conflict("A user with this email already exists.");
            var role = await db.Roles.FirstAsync(x => x.Name == r.Role);
            var user = new User { Email = email, DisplayName = r.DisplayName.Trim(), PasswordHash = hasher.HashPassword(new object(), r.Password) };
            db.Users.Add(user);
            db.TenantUsers.Add(new TenantUser { TenantId = tenantId, UserId = user.Id, RoleId = role.Id });
            db.Audit("User.Created", nameof(User), user.Id.ToString(), $"{email} as {r.Role}");
            await db.SaveChangesAsync();
            return Results.Created($"/api/identity/users/{user.Id}", new { user.Id, user.Email, user.DisplayName, role = r.Role, isActive = true });
        }).WithValidation<CreateUserRequest>().RequirePermission(Permissions.UsersManage);

        users.MapPut("/{id:guid}", async (Guid id, UpdateUserRequest r, ITenantContext ctx, IdentityDbContext db) =>
        {
            var tu = await db.TenantUsers.Include(t => t.User).FirstOrDefaultAsync(t => t.UserId == id) ?? throw AppException.NotFound("User");
            var role = await db.Roles.FirstAsync(x => x.Name == r.Role);
            if (tu.UserId == ctx.UserId && (!r.IsActive || r.Role != Roles.TenantAdmin)) throw AppException.Rule("You cannot demote or deactivate yourself.");
            tu.User.DisplayName = r.DisplayName.Trim(); tu.RoleId = role.Id; tu.IsActive = r.IsActive;
            db.Audit("User.Updated", nameof(User), id.ToString(), $"{r.Role}, active={r.IsActive}");
            await db.SaveChangesAsync();
            return Results.Ok(new { id, r.DisplayName, role = r.Role, r.IsActive });
        }).WithValidation<UpdateUserRequest>().RequirePermission(Permissions.UsersManage);

        users.MapDelete("/{id:guid}", async (Guid id, ITenantContext ctx, IdentityDbContext db) =>
        {
            var tu = await db.TenantUsers.Include(t => t.User).FirstOrDefaultAsync(t => t.UserId == id) ?? throw AppException.NotFound("User");
            if (tu.UserId == ctx.UserId) throw AppException.Rule("You cannot delete yourself.");
            db.Audit("User.Deleted", nameof(User), id.ToString(), tu.User.Email);
            db.Users.Remove(tu.User); // cascades to the membership row
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).RequirePermission(Permissions.UsersManage);

        g.MapGet("/roles", async (IdentityDbContext db) =>
            await db.Roles.AsNoTracking().Where(r => r.Name != Roles.PlatformAdmin)
                .Select(r => new { r.Name, r.Description, permissions = r.Permissions.Select(p => p.Permission.Code).ToList() }).ToListAsync())
            .RequireAuthorization(Policies.TenantMember).WithTags("Users");

        // ---- Platform ----
        g.MapGet("/admin/usage", async (IdentityDbContext db) =>
            await db.TenantUsers.AsNoTracking().GroupBy(t => t.TenantId).Select(x => new { tenantId = x.Key, users = x.Count() }).ToListAsync())
            .RequireAuthorization(Policies.PlatformAdmin).WithTags("Platform");

        // ---- Internal (service-to-service) ----
        g.MapGet("/internal/membership", async (string externalId, string? email, HttpContext http, IConfiguration c, DbMembershipResolver r) =>
        {
            if (http.Request.Headers["X-Internal-Key"] != c["Messaging:InternalKey"]) return Results.Unauthorized();
            var m = await r.ResolveAsync(externalId, email, default);
            return m is null ? Results.NotFound() : Results.Ok(m);
        }).ExcludeFromDescription().AllowAnonymous();
    }

    static object ToProfile(Membership m) => new { id = m.UserId, email = m.Email, name = m.Name, role = m.Role, tenantId = m.TenantId, tenantCode = m.TenantCode, permissions = m.Permissions };
}
