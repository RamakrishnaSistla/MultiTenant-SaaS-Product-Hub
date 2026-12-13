using ProductHub.BuildingBlocks.Domain;

namespace ProductHub.Tenant.Api.Domain;

public static class RegistrationStatus
{
    public const string PendingEmailVerification = "PendingEmailVerification";
    public const string UnderReview = "UnderReview";
    public const string Approved = "Approved";      // approved by platform admin, provisioning in progress
    public const string Rejected = "Rejected";
    public const string Completed = "Completed";    // tenant provisioned and active
}

public class SubscriptionPlan : Entity
{
    public string Code { get; set; } = "";
    public string Name { get; set; } = "";
    public string Description { get; set; } = "";
    public decimal MonthlyPrice { get; set; }
    public int MaxUsers { get; set; }
    public int MaxProducts { get; set; }
    /// <summary>Comma-separated feature keys, e.g. "product-images,audit-history".</summary>
    public string Features { get; set; } = "";
    public bool IsActive { get; set; } = true;
    public int SortOrder { get; set; }
}

public class TenantRegistration : Entity
{
    public string OrganizationName { get; set; } = "";
    public string OrganizationType { get; set; } = "";
    public string BusinessEmail { get; set; } = "";
    public string Phone { get; set; } = "";
    public string Country { get; set; } = "";
    public string AddressLine { get; set; } = "";
    public string City { get; set; } = "";
    public string PostalCode { get; set; } = "";
    public string AdminFirstName { get; set; } = "";
    public string AdminLastName { get; set; } = "";
    public string AdminEmail { get; set; } = "";
    public string AdminPasswordHash { get; set; } = "";
    public string PlanCode { get; set; } = "free";
    public DateTime TermsAcceptedAt { get; set; }
    public string Status { get; set; } = RegistrationStatus.PendingEmailVerification;
    public string VerificationTokenHash { get; set; } = "";
    public DateTime VerificationExpiresAt { get; set; }
    public DateTime? EmailVerifiedAt { get; set; }
    public string? DecisionBy { get; set; }
    public DateTime? DecidedAt { get; set; }
    public string? DecisionComment { get; set; }
    public string? RejectionReason { get; set; }
    public Guid? TenantId { get; set; }
    public string? TenantCode { get; set; }
}

/// <summary>Root tenant record. Tenant-owned child rows (config, subscription) carry TenantId and are filtered.</summary>
public class Tenant : Entity
{
    public string Code { get; set; } = "";
    public string Name { get; set; } = "";
    public string OrganizationType { get; set; } = "";
    public string Country { get; set; } = "";
    public string ContactEmail { get; set; } = "";
    public string AdminEmail { get; set; } = "";
    public string Status { get; set; } = TenantStatuses.Provisioning;
    public Guid RegistrationId { get; set; }
    public DateTime? ActivatedAt { get; set; }
    public string? SuspensionReason { get; set; }
}

public class TenantConfiguration : Entity, ITenantScoped
{
    public Guid TenantId { get; set; }
    public string DisplayName { get; set; } = "";
    public string TimeZone { get; set; } = "UTC";
    public string Locale { get; set; } = "en-US";
    public string PrimaryColor { get; set; } = "#4f46e5";
    public string SupportEmail { get; set; } = "";
    public bool AllowUserInvitations { get; set; } = true;
    public string Currency { get; set; } = "USD";
}

public class TenantSubscription : Entity, ITenantScoped
{
    public Guid TenantId { get; set; }
    public Guid PlanId { get; set; }
    public SubscriptionPlan Plan { get; set; } = null!;
    public string PlanCode { get; set; } = "";
    public string Status { get; set; } = "Active"; // Active | Replaced
    public DateTime StartedAt { get; set; }
    public DateTime? EndedAt { get; set; }
    public bool IsCurrent { get; set; } = true;
}
