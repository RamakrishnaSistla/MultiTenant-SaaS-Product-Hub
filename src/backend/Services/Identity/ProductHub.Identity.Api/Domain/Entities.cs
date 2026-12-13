using ProductHub.BuildingBlocks.Domain;

namespace ProductHub.Identity.Api.Domain;

public class Permission : Entity
{
    public string Code { get; set; } = "";
    public string Description { get; set; } = "";
}

public class Role : Entity
{
    public string Name { get; set; } = "";
    public string Description { get; set; } = "";
    public List<RolePermission> Permissions { get; set; } = [];
}

public class RolePermission
{
    public Guid RoleId { get; set; }
    public Guid PermissionId { get; set; }
    public Permission Permission { get; set; } = null!;
}

/// <summary>A person. Credentials live here only in Dev auth mode; with Entra ID the ExternalId (oid) links the account.</summary>
public class User : Entity
{
    public string Email { get; set; } = "";
    public string DisplayName { get; set; } = "";
    public string? PasswordHash { get; set; }
    public string? ExternalId { get; set; }
    public bool IsPlatformAdmin { get; set; }
    public bool IsActive { get; set; } = true;
    public DateTime? LastLoginAt { get; set; }
}

/// <summary>Tenant membership: which tenant a user belongs to and with which role. Source of truth for tenant identification.</summary>
public class TenantUser : Entity, ITenantScoped
{
    public Guid TenantId { get; set; }
    public Guid UserId { get; set; }
    public User User { get; set; } = null!;
    public Guid RoleId { get; set; }
    public Role Role { get; set; } = null!;
    public bool IsActive { get; set; } = true;
}
