using System.Text.Json;
using System.Text.Json.Serialization;

namespace ProductHub.BuildingBlocks.Messaging;

public interface IIntegrationEvent;

public record EventEnvelope(Guid EventId, string Type, Guid? TenantId, DateTime OccurredAt, string Payload);

public static class EventJson
{
    public static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web) { Converters = { new JsonStringEnumConverter() } };
}

// ---- Integration event contracts (the only thing services share about each other) ----

public record TenantRegistrationSubmitted(Guid RegistrationId, string OrganizationName, string OrganizationType, string BusinessEmail,
    string Country, string AdminName, string AdminEmail, string PlanCode) : IIntegrationEvent;

public record TenantRegistrationApproved(Guid RegistrationId, string ApprovedBy, string? Comment) : IIntegrationEvent;

public record TenantRegistrationRejected(Guid RegistrationId, string RejectedBy, string Reason) : IIntegrationEvent;

public record TenantProvisioningCompleted(Guid TenantId, string TenantCode, string TenantName, Guid RegistrationId, string AdminEmail,
    string AdminName, string AdminPasswordHash, string PlanCode, int MaxProducts, int MaxUsers, string Features) : IIntegrationEvent;

public record TenantAdminAssociated(Guid TenantId, Guid UserId, string Email) : IIntegrationEvent;

public record TenantActivated(Guid TenantId, string TenantCode, string TenantName, string PlanCode, int MaxProducts, int MaxUsers, string Features) : IIntegrationEvent;

public record TenantStatusChanged(Guid TenantId, string Status) : IIntegrationEvent;

public record TenantSubscriptionChanged(Guid TenantId, string PlanCode, int MaxProducts, int MaxUsers, string Features) : IIntegrationEvent;


