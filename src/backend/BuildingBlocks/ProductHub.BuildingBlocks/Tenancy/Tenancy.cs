using System.Security.Claims;
using Microsoft.Extensions.Caching.Memory;
using ProductHub.BuildingBlocks.Domain;

namespace ProductHub.BuildingBlocks.Tenancy;

public static class ClaimNames
{
    public const string Subject = "sub";
    public const string Email = "email";
    public const string Name = "name";
    public const string Role = "role";
    public const string TenantId = "tenant_id";
    public const string TenantCode = "tenant_code";
    public const string Permission = "permission";
    public const string ObjectId = "oid";
}

/// <summary>
/// The resolved identity of the caller. The tenant id ALWAYS comes from validated token claims
/// (or server-side membership lookup), never from request bodies, headers or query strings.
/// </summary>
public interface ITenantContext
{
    Guid? TenantId { get; }
    Guid? UserId { get; }
    string? UserName { get; }
    string? Email { get; }
    string? Role { get; }
    bool IsPlatformAdmin { get; }
    bool IsSystem { get; }
    bool HasPermission(string permission);
    Guid RequireTenantId();
}

public class TenantContext : ITenantContext
{
    private HashSet<string> _permissions = [];
    public Guid? TenantId { get; private set; }
    public Guid? UserId { get; private set; }
    public string? UserName { get; private set; }
    public string? Email { get; private set; }
    public string? Role { get; private set; }
    public bool IsPlatformAdmin { get; private set; }
    public bool IsSystem { get; private set; }

    public bool HasPermission(string permission) => _permissions.Contains(permission);

    public Guid RequireTenantId() => TenantId ?? throw AppException.Forbidden("A tenant context is required for this operation.");

    /// <summary>Background work (event handlers, outbox) runs as the system and may cross tenants explicitly.</summary>
    public void UseSystem() => IsSystem = true;

    public void Populate(ClaimsPrincipal user)
    {
        if (user.Identity?.IsAuthenticated != true) return;
        string? Get(string type) => user.FindFirst(type)?.Value;
        TenantId = Guid.TryParse(Get(ClaimNames.TenantId), out var t) ? t : null;
        UserId = Guid.TryParse(Get(ClaimNames.Subject), out var u) ? u : null;
        UserName = Get(ClaimNames.Name) ?? Get(ClaimNames.Email);
        Email = Get(ClaimNames.Email);
        Role = user.FindAll(ClaimNames.Role).Select(c => c.Value).FirstOrDefault();
        IsPlatformAdmin = user.IsInRole(Roles.PlatformAdmin) || user.FindAll(ClaimNames.Role).Any(c => c.Value == Roles.PlatformAdmin);
        _permissions = user.FindAll(ClaimNames.Permission).Select(c => c.Value).ToHashSet();
    }
}

public class TenantContextMiddleware(RequestDelegate next)
{
    public Task InvokeAsync(HttpContext http, TenantContext ctx)
    {
        ctx.Populate(http.User);
        return next(http);
    }
}

/// <summary>Tenant-scoped in-memory cache. Keys are always prefixed with the caller's tenant id.</summary>
public class TenantCache(Microsoft.Extensions.Caching.Memory.IMemoryCache cache, ITenantContext tenant)
{
    public Task<T?> GetOrCreateAsync<T>(string key, Func<Task<T>> factory, TimeSpan? ttl = null) =>
        cache.GetOrCreateAsync($"{tenant.RequireTenantId()}:{key}", e =>
        {
            e.AbsoluteExpirationRelativeToNow = ttl ?? TimeSpan.FromMinutes(5);
            return factory()!;
        })!;

    public void Remove(string key) => cache.Remove($"{tenant.RequireTenantId()}:{key}");
}


