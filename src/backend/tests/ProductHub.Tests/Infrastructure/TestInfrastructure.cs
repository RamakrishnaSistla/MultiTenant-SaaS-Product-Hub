using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using ProductHub.BuildingBlocks.Domain;
using ProductHub.BuildingBlocks.Persistence;
using ProductHub.BuildingBlocks.Security;
using ProductHub.BuildingBlocks.Tenancy;

[assembly: CollectionBehavior(DisableTestParallelization = true)]

namespace ProductHub.Tests.Infrastructure;

/// <summary>Hosts one service in-process on its own SQLite database.</summary>
public class ServiceFactory<TMarker>(string messaging = "None", Action<IWebHostBuilder>? configure = null) : WebApplicationFactory<TMarker> where TMarker : class
{
    private readonly string _db = Path.Combine(Path.GetTempPath(), $"producthub-test-{Guid.NewGuid():N}.db");

    protected override void ConfigureWebHost(Microsoft.AspNetCore.Hosting.IWebHostBuilder builder)
    {
        builder.UseEnvironment("Testing");
        builder.ConfigureAppConfiguration((_, c) => c.AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Database:Provider"] = "Sqlite",
            ["ConnectionStrings:Default"] = $"Data Source={_db}",
            ["Messaging:Provider"] = messaging,
            ["Messaging:OutboxPollMs"] = "100",
            ["Dev:ExposeVerificationToken"] = "true",
            ["Storage:LocalPath"] = Path.Combine(Path.GetTempPath(), "producthub-test-files", Guid.NewGuid().ToString("N"))
        }));
        configure?.Invoke(builder);
    }

    /// <summary>Runs code against the service database as the system (bypassing tenant filters), e.g. for seeding.</summary>
    public async Task WithDbAsync<TDb>(Func<TDb, Task> action) where TDb : ServiceDbContext
    {
        using var scope = Services.CreateScope();
        scope.ServiceProvider.GetRequiredService<TenantContext>().UseSystem();
        await action(scope.ServiceProvider.GetRequiredService<TDb>());
    }

    /// <summary>Runs code against the database as a specific caller, with EF tenant filters active.</summary>
    public async Task<T> AsCallerAsync<TDb, T>(string token, Func<TDb, Task<T>> action) where TDb : ServiceDbContext
    {
        using var scope = Services.CreateScope();
        var jwt = new System.IdentityModel.Tokens.Jwt.JwtSecurityTokenHandler().ReadJwtToken(token);
        scope.ServiceProvider.GetRequiredService<TenantContext>().Populate(new ClaimsPrincipal(new ClaimsIdentity(jwt.Claims, "test", ClaimNames.Name, ClaimNames.Role)));
        return await action(scope.ServiceProvider.GetRequiredService<TDb>());
    }

    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);
        SqliteConnection.ClearAllPools();
        foreach (var f in new[] { _db, _db + "-shm", _db + "-wal" }) try { File.Delete(f); } catch { }
    }
}

public static class TestTokens
{
    private static readonly DevTokenIssuer Issuer = new(new JwtOptions());

    private static readonly string[] AdminPerms = [Permissions.ProductsRead, Permissions.ProductsWrite, Permissions.UsersManage, Permissions.SettingsManage, Permissions.SubscriptionManage, Permissions.AuditRead];
    private static readonly string[] UserPerms = [Permissions.ProductsRead, Permissions.ProductsWrite];
    private static readonly string[] PlatformPerms = [Permissions.TenantsManage, Permissions.PlansManage, Permissions.WorkflowApprove, Permissions.AuditRead];

    public static string Platform() => Issuer.Issue(new Membership(Guid.NewGuid(), "admin@producthub.local", "Platform Admin", Roles.PlatformAdmin, null, null, PlatformPerms)).Token;
    public static string TenantAdmin(Guid tenantId, Guid? userId = null, string email = "admin@t.test") =>
        Issuer.Issue(new Membership(userId ?? Guid.NewGuid(), email, "Tenant Admin", Roles.TenantAdmin, tenantId, "T", AdminPerms)).Token;
    public static string TenantUser(Guid tenantId, Guid? userId = null) =>
        Issuer.Issue(new Membership(userId ?? Guid.NewGuid(), "user@t.test", "Tenant User", Roles.TenantUser, tenantId, "T", UserPerms)).Token;

    public static string Tampered(string token) => token[..^4] + (token[^4] == 'A' ? "BBBB" : "AAAA");

    public static string Expired()
    {
        var o = new JwtOptions { LifetimeMinutes = -10 };
        return new DevTokenIssuer(o).Issue(new Membership(Guid.NewGuid(), "x@t.test", "X", Roles.TenantAdmin, Guid.NewGuid(), "T", AdminPerms)).Token;
    }
}

public static class HttpExtensions
{
    public static HttpClient As(this HttpClient c, string? token)
    {
        c.DefaultRequestHeaders.Authorization = token is null ? null : new AuthenticationHeaderValue("Bearer", token);
        return c;
    }

    public static async Task<JsonElement> JsonOk(this Task<HttpResponseMessage> t) => await (await t).JsonOk();

    public static async Task<JsonElement> Json(this HttpResponseMessage r) => await r.Content.ReadFromJsonAsync<JsonElement>();

    public static async Task<JsonElement> JsonOk(this HttpResponseMessage r)
    {
        var body = await r.Content.ReadAsStringAsync();
        Assert.True(r.IsSuccessStatusCode, $"{(int)r.StatusCode} {r.RequestMessage?.RequestUri}: {body}");
        return JsonSerializer.Deserialize<JsonElement>(body);
    }
}



