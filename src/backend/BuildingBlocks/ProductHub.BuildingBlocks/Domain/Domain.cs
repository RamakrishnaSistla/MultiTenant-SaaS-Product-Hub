namespace ProductHub.BuildingBlocks.Domain;

/// <summary>Base class for all persisted entities. Audit columns are stamped by <c>ServiceDbContext</c>.</summary>
public abstract class Entity
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public DateTime CreatedAt { get; set; }
    public string? CreatedBy { get; set; }
    public DateTime? UpdatedAt { get; set; }
    public string? UpdatedBy { get; set; }
}

/// <summary>Marks an entity as owned by a tenant. Guid.Empty means "platform scope".</summary>
public interface ITenantScoped
{
    Guid TenantId { get; set; }
}

public static class Roles
{
    public const string PlatformAdmin = "PlatformAdmin";
    public const string TenantAdmin = "TenantAdmin";
    public const string TenantUser = "TenantUser";
}

public static class Permissions
{
    public const string ProductsRead = "products.read";
    public const string ProductsWrite = "products.write";
    public const string UsersManage = "users.manage";
    public const string SettingsManage = "settings.manage";
    public const string SubscriptionManage = "subscription.manage";
    public const string AuditRead = "audit.read";
    public const string WorkflowApprove = "workflow.approve";
    public const string TenantsManage = "tenants.manage";
    public const string PlansManage = "plans.manage";
}

public static class TenantStatuses
{
    public const string Provisioning = "Provisioning";
    public const string Active = "Active";
    public const string Suspended = "Suspended";
}

/// <summary>Local, read-only copy of tenant facts kept up to date from integration events.</summary>
public class TenantProjection
{
    public Guid TenantId { get; set; }
    public string Code { get; set; } = "";
    public string Name { get; set; } = "";
    public string Status { get; set; } = TenantStatuses.Active;
    public string PlanCode { get; set; } = "free";
    public int MaxProducts { get; set; }
    public int MaxUsers { get; set; }
    public string Features { get; set; } = "";
    public DateTime UpdatedAt { get; set; }
}

public class AuditLog : Entity, ITenantScoped
{
    public Guid TenantId { get; set; }
    public string Action { get; set; } = "";
    public string EntityType { get; set; } = "";
    public string? EntityId { get; set; }
    public string? Actor { get; set; }
    public string? Details { get; set; }
}

public class OutboxMessage
{
    public Guid Id { get; set; }
    public string Type { get; set; } = "";
    public string Envelope { get; set; } = "";
    public DateTime CreatedAt { get; set; }
    public DateTime NextAttemptAt { get; set; }
    public DateTime? SentAt { get; set; }
    public int Attempts { get; set; }
    public string Status { get; set; } = "Pending"; // Pending | Sent | Failed (dead-lettered)
    public string? Error { get; set; }
}

public class ProcessedMessage
{
    public Guid EventId { get; set; }
    public string Handler { get; set; } = "";
    public DateTime ProcessedAt { get; set; }
}

public class AppException(int statusCode, string title, string? detail = null) : Exception(detail ?? title)
{
    public int StatusCode { get; } = statusCode;
    public string Title { get; } = title;
    public static AppException NotFound(string what) => new(404, "Not found", $"{what} was not found.");
    public static AppException Conflict(string detail) => new(409, "Conflict", detail);
    public static AppException Forbidden(string detail) => new(403, "Forbidden", detail);
    public static AppException Rule(string detail) => new(422, "Business rule violated", detail);
}

public class TenantIsolationException(string message) : Exception(message);

public class PagedResult<T>
{
    public IReadOnlyList<T> Items { get; init; } = [];
    public int Total { get; init; }
    public int Page { get; init; }
    public int PageSize { get; init; }
}

