using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using ProductHub.BuildingBlocks.Domain;
using ProductHub.Identity.Api;
using ProductHub.Identity.Api.Domain;
using ProductHub.Identity.Api.Infrastructure;
using ProductHub.Tests.Infrastructure;

namespace ProductHub.Tests;

public class IdentityAndAuthorizationTests : IAsyncLifetime
{
    private readonly ServiceFactory<ApiMarker> _factory = new();
    private readonly Guid _a = Guid.NewGuid(), _b = Guid.NewGuid();
    private Guid _adminA, _adminB, _userA;
    private HttpClient _http = null!;
    private const string Pwd = "Passw0rd!";

    public async Task InitializeAsync()
    {
        _http = _factory.CreateClient();
        await _factory.WithDbAsync<IdentityDbContext>(async db =>
        {
            var hasher = new PasswordHasher<object>();
            async Task<Guid> Add(Guid tenant, string email, string role)
            {
                var u = new User { Email = email, DisplayName = email, PasswordHash = hasher.HashPassword(new object(), Pwd) };
                db.Users.Add(u);
                db.TenantUsers.Add(new TenantUser { TenantId = tenant, UserId = u.Id, RoleId = (await db.Roles.FirstAsync(r => r.Name == role)).Id });
                await db.SaveChangesAsync();
                return u.Id;
            }
            foreach (var (id, code, max) in new[] { (_a, "A", 3), (_b, "B", 3) })
                db.TenantProjections.Add(new TenantProjection { TenantId = id, Code = code, Name = code, Status = TenantStatuses.Active, PlanCode = "free", MaxUsers = max, MaxProducts = 10 });
            await db.SaveChangesAsync();
            _adminA = await Add(_a, "admin@a.test", Roles.TenantAdmin);
            _userA = await Add(_a, "user@a.test", Roles.TenantUser);
            _adminB = await Add(_b, "admin@b.test", Roles.TenantAdmin);
        });
    }

    public Task DisposeAsync() { _factory.Dispose(); return Task.CompletedTask; }

    private async Task<string> Login(string email, string password = Pwd) =>
        (await _http.As(null).PostAsJsonAsync("/api/identity/auth/login", new { email, password }).JsonOk()).GetProperty("accessToken").GetString()!;

    [Fact]
    public async Task Seeded_platform_admin_can_sign_in_and_has_no_tenant()
    {
        var token = await Login("admin@producthub.local", "Admin#12345");
        var jwt = new JwtSecurityTokenHandler().ReadJwtToken(token);
        Assert.Contains(jwt.Claims, c => c.Type == "role" && c.Value == Roles.PlatformAdmin);
        Assert.DoesNotContain(jwt.Claims, c => c.Type == "tenant_id");
        Assert.Contains(jwt.Claims, c => c.Type == "permission" && c.Value == Permissions.TenantsManage);
    }

    [Fact]
    public async Task Wrong_password_is_rejected()
    {
        var res = await _http.As(null).PostAsJsonAsync("/api/identity/auth/login", new { email = "admin@a.test", password = "nope-nope" });
        Assert.Equal(HttpStatusCode.Unauthorized, res.StatusCode);
    }

    [Fact]
    public async Task Tenant_membership_is_resolved_server_side_into_the_token()
    {
        var jwt = new JwtSecurityTokenHandler().ReadJwtToken(await Login("admin@a.test"));
        Assert.Equal(_a.ToString(), jwt.Claims.Single(c => c.Type == "tenant_id").Value);
        Assert.Equal(Roles.TenantAdmin, jwt.Claims.Single(c => c.Type == "role").Value);
    }

    [Fact]
    public async Task Users_of_a_suspended_tenant_cannot_sign_in()
    {
        await _factory.WithDbAsync<IdentityDbContext>(async db =>
        {
            db.TenantProjections.First(p => p.TenantId == _a).Status = TenantStatuses.Suspended;
            await db.SaveChangesAsync();
        });
        Assert.Equal(HttpStatusCode.Forbidden, (await _http.As(null).PostAsJsonAsync("/api/identity/auth/login", new { email = "admin@a.test", password = Pwd })).StatusCode);
        Assert.NotNull(await Login("admin@b.test")); // other tenant unaffected
    }

    [Fact]
    public async Task Requests_without_a_valid_token_are_unauthorized()
    {
        Assert.Equal(HttpStatusCode.Unauthorized, (await _http.As(null).GetAsync("/api/identity/users")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await _http.As(TestTokens.Tampered(TestTokens.TenantAdmin(_a))).GetAsync("/api/identity/users")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await _http.As(TestTokens.Expired()).GetAsync("/api/identity/users")).StatusCode);
    }

    [Fact]
    public async Task Tenant_admin_lists_only_users_of_their_own_tenant()
    {
        var users = await _http.As(await Login("admin@a.test")).GetAsync("/api/identity/users").JsonOk();
        var emails = users.EnumerateArray().Select(u => u.GetProperty("email").GetString()).ToList();
        Assert.Equal(2, emails.Count);
        Assert.DoesNotContain("admin@b.test", emails);
    }

    [Fact]
    public async Task Tenant_user_without_admin_role_cannot_manage_users()
    {
        Assert.Equal(HttpStatusCode.Forbidden, (await _http.As(await Login("user@a.test")).GetAsync("/api/identity/users")).StatusCode);
    }

    [Fact]
    public async Task Platform_admin_is_not_a_tenant_admin()
    {
        Assert.Equal(HttpStatusCode.Forbidden, (await _http.As(await Login("admin@producthub.local", "Admin#12345")).GetAsync("/api/identity/users")).StatusCode);
    }

    [Fact]
    public async Task Tenant_admin_cannot_modify_or_delete_users_of_another_tenant()
    {
        var token = await Login("admin@a.test");
        var put = await _http.As(token).PutAsJsonAsync($"/api/identity/users/{_adminB}", new { displayName = "pwned", role = "TenantUser", isActive = false });
        Assert.Equal(HttpStatusCode.NotFound, put.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await _http.As(token).DeleteAsync($"/api/identity/users/{_adminB}")).StatusCode);
        await _factory.WithDbAsync<IdentityDbContext>(async db => Assert.True((await db.TenantUsers.IgnoreQueryFilters().FirstAsync(t => t.UserId == _adminB)).IsActive));
    }

    [Fact]
    public async Task Creating_users_respects_the_plan_limit_and_unique_email()
    {
        var token = await Login("admin@a.test");
        var created = await _http.As(token).PostAsJsonAsync("/api/identity/users", new { email = "new@a.test", displayName = "New", role = "TenantUser", password = "Passw0rd!" });
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        // free plan: max 3 users -> the next one is refused
        var over = await _http.As(token).PostAsJsonAsync("/api/identity/users", new { email = "over@a.test", displayName = "Over", role = "TenantUser", password = "Passw0rd!" });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, over.StatusCode);
        var dup = await _http.As(await Login("admin@b.test")).PostAsJsonAsync("/api/identity/users", new { email = "new@a.test", displayName = "Dup", role = "TenantUser", password = "Passw0rd!" });
        Assert.Equal(HttpStatusCode.Conflict, dup.StatusCode);
    }

    [Fact]
    public async Task Admins_cannot_deactivate_themselves()
    {
        var token = await Login("admin@a.test");
        var res = await _http.As(token).PutAsJsonAsync($"/api/identity/users/{_adminA}", new { displayName = "me", role = "TenantAdmin", isActive = false });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, res.StatusCode);
    }

    [Fact]
    public async Task Platform_usage_returns_user_counts_per_tenant()
    {
        var usage = await _http.As(TestTokens.Platform()).GetAsync("/api/identity/admin/usage").JsonOk();
        Assert.Equal(2, usage.EnumerateArray().Single(u => u.GetProperty("tenantId").GetGuid() == _a).GetProperty("users").GetInt32());
        Assert.Equal(HttpStatusCode.Forbidden, (await _http.As(TestTokens.TenantAdmin(_a)).GetAsync("/api/identity/admin/usage")).StatusCode);
    }
}
