using System.IdentityModel.Tokens.Jwt;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Text;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.IdentityModel.Tokens;
using ProductHub.BuildingBlocks.Domain;
using ProductHub.BuildingBlocks.Tenancy;

namespace ProductHub.BuildingBlocks.Security;

public static class Policies
{
    public const string PlatformAdmin = "PlatformAdmin";
    public const string TenantMember = "TenantMember";
    public const string TenantAdmin = "TenantAdmin";
}

public record Membership(Guid UserId, string Email, string Name, string Role, Guid? TenantId, string? TenantCode, string[] Permissions);

/// <summary>Server-side tenant membership lookup (used when the token comes from Entra ID and has no tenant claim).</summary>
public interface IMembershipResolver
{
    Task<Membership?> ResolveAsync(string externalId, string? email, CancellationToken ct);
}

public class JwtOptions
{
    public string Issuer { get; set; } = "producthub-dev";
    public string Audience { get; set; } = "producthub";
    public string SigningKey { get; set; } = "dev-only-signing-key-change-me-0123456789abcdef";
    public int LifetimeMinutes { get; set; } = 120;
}

/// <summary>Issues the local development JWT. In Entra mode this class is not used; Entra issues the tokens.</summary>
public class DevTokenIssuer(JwtOptions o)
{
    public (string Token, DateTime ExpiresAt) Issue(Membership m)
    {
        var claims = new List<Claim>
        {
            new(ClaimNames.Subject, m.UserId.ToString()),
            new(ClaimNames.Email, m.Email),
            new(ClaimNames.Name, m.Name),
            new(ClaimNames.Role, m.Role)
        };
        if (m.TenantId is { } t) claims.Add(new(ClaimNames.TenantId, t.ToString()));
        if (m.TenantCode is { } c) claims.Add(new(ClaimNames.TenantCode, c));
        claims.AddRange(m.Permissions.Select(p => new Claim(ClaimNames.Permission, p)));

        var expires = DateTime.UtcNow.AddMinutes(o.LifetimeMinutes);
        var creds = new SigningCredentials(new SymmetricSecurityKey(Encoding.UTF8.GetBytes(o.SigningKey)), SecurityAlgorithms.HmacSha256);
        var notBefore = DateTime.UtcNow.AddSeconds(-5);
        if (expires <= notBefore) notBefore = expires.AddMinutes(-5);
        var jwt = new JwtSecurityToken(o.Issuer, o.Audience, claims, notBefore, expires, creds);
        return (new JwtSecurityTokenHandler().WriteToken(jwt), expires);
    }
}

/// <summary>Adds tenant/role claims to an Entra ID principal by asking the Identity service who the user is.</summary>
public class MembershipClaimsTransformation(IMembershipResolver resolver, IMemoryCache cache) : IClaimsTransformation
{
    public async Task<ClaimsPrincipal> TransformAsync(ClaimsPrincipal principal)
    {
        if (principal.Identity?.IsAuthenticated != true || principal.HasClaim(c => c.Type == ClaimNames.Permission)) return principal;
        var oid = principal.FindFirst(ClaimNames.ObjectId)?.Value ?? principal.FindFirst("http://schemas.microsoft.com/identity/claims/objectidentifier")?.Value;
        if (oid is null) return principal;
        var email = principal.FindFirst("preferred_username")?.Value ?? principal.FindFirst(ClaimNames.Email)?.Value;

        var m = await cache.GetOrCreateAsync($"membership:{oid}", async e =>
        {
            e.AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(2);
            return await resolver.ResolveAsync(oid, email, CancellationToken.None);
        });
        if (m is null) return principal;

        var id = new ClaimsIdentity();
        id.AddClaim(new Claim(ClaimNames.Subject, m.UserId.ToString()));
        id.AddClaim(new Claim(ClaimNames.Role, m.Role));
        id.AddClaim(new Claim(ClaimNames.Email, m.Email));
        id.AddClaim(new Claim(ClaimNames.Name, m.Name));
        if (m.TenantId is { } t) id.AddClaim(new Claim(ClaimNames.TenantId, t.ToString()));
        foreach (var p in m.Permissions) id.AddClaim(new Claim(ClaimNames.Permission, p));
        principal.AddIdentity(id);
        return principal;
    }
}

public class HttpMembershipResolver(IHttpClientFactory http, IConfiguration config) : IMembershipResolver
{
    public async Task<Membership?> ResolveAsync(string externalId, string? email, CancellationToken ct)
    {
        var client = http.CreateClient("identity-internal");
        using var req = new HttpRequestMessage(HttpMethod.Get, $"{config["Services:Identity"]!.TrimEnd('/')}/internal/membership?externalId={Uri.EscapeDataString(externalId)}&email={Uri.EscapeDataString(email ?? "")}");
        req.Headers.Add("X-Internal-Key", config["Messaging:InternalKey"]);
        using var res = await client.SendAsync(req, ct);
        return res.IsSuccessStatusCode ? await res.Content.ReadFromJsonAsync<Membership>(cancellationToken: ct) : null;
    }
}

public static class SecurityExtensions
{
    /// <summary>
    /// Auth:Mode = Dev  -> locally issued HS256 JWTs (Identity service /auth/login).
    /// Auth:Mode = Entra -> Microsoft Entra ID tokens (OpenID Connect / OAuth 2.0), roles from app roles.
    /// </summary>
    public static IServiceCollection AddProductHubAuth(this IServiceCollection services, IConfiguration config)
    {
        var mode = config["Auth:Mode"] ?? "Dev";
        var jwt = config.GetSection("Auth:Dev").Get<JwtOptions>() ?? new JwtOptions();
        services.AddSingleton(jwt);

        services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(o =>
        {
            o.MapInboundClaims = false;
            if (mode.Equals("Entra", StringComparison.OrdinalIgnoreCase))
            {
                o.Authority = $"https://login.microsoftonline.com/{config["Auth:Entra:TenantId"]}/v2.0";
                o.Audience = config["Auth:Entra:Audience"];
                o.TokenValidationParameters.RoleClaimType = "roles";
                o.TokenValidationParameters.NameClaimType = "name";
            }
            else
            {
                o.TokenValidationParameters = new TokenValidationParameters
                {
                    ValidateIssuer = true, ValidIssuer = jwt.Issuer,
                    ValidateAudience = true, ValidAudience = jwt.Audience,
                    ValidateIssuerSigningKey = true, IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwt.SigningKey)),
                    ValidateLifetime = true, ClockSkew = TimeSpan.FromSeconds(30),
                    RoleClaimType = ClaimNames.Role, NameClaimType = ClaimNames.Name
                };
            }
        });

        if (mode.Equals("Entra", StringComparison.OrdinalIgnoreCase))
        {
            services.AddHttpClient("identity-internal");
            services.AddMemoryCache();
            services.AddScoped<IClaimsTransformation, MembershipClaimsTransformation>();
            services.TryAddScoped<IMembershipResolver, HttpMembershipResolver>();
        }

        services.AddAuthorizationBuilder()
            .AddPolicy(Policies.PlatformAdmin, p => p.RequireAuthenticatedUser().RequireRole(Roles.PlatformAdmin))
            .AddPolicy(Policies.TenantMember, p => p.RequireAuthenticatedUser().RequireClaim(ClaimNames.TenantId).RequireRole(Roles.TenantAdmin, Roles.TenantUser))
            .AddPolicy(Policies.TenantAdmin, p => p.RequireAuthenticatedUser().RequireClaim(ClaimNames.TenantId).RequireRole(Roles.TenantAdmin));
        return services;
    }
}



