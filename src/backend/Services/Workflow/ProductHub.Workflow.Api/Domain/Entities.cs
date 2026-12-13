using ProductHub.BuildingBlocks.Domain;

namespace ProductHub.Workflow.Api.Domain;

public static class InstanceStatus
{
    public const string InProgress = "InProgress";
    public const string Approved = "Approved";
    public const string Rejected = "Rejected";
}

public static class Codes
{
    public const string TenantRegistration = "tenant-registration-approval";
    public const string GenericApproval = "generic-approval";
    public const string TenantRegistrationSubject = "TenantRegistration";
}

/// <summary>A reusable, data-driven workflow: stages joined by named transitions (actions).</summary>
public class WorkflowDefinition : Entity
{
    public string Code { get; set; } = "";
    public string Name { get; set; } = "";
    public string Description { get; set; } = "";
    public int Version { get; set; } = 1;
    public bool IsActive { get; set; } = true;
    public List<WorkflowStage> Stages { get; set; } = [];
    public List<WorkflowTransition> Transitions { get; set; } = [];
}

public class WorkflowStage : Entity
{
    public Guid DefinitionId { get; set; }
    public string Name { get; set; } = "";
    public int Order { get; set; }
    /// <summary>Role that may act at this stage (PlatformAdmin, TenantAdmin, TenantUser). Empty for terminal stages.</summary>
    public string AssignedRole { get; set; } = "";
    public bool IsInitial { get; set; }
    public bool IsTerminal { get; set; }
    /// <summary>For terminal stages: Approved or Rejected.</summary>
    public string? Outcome { get; set; }
}

public class WorkflowTransition : Entity
{
    public Guid DefinitionId { get; set; }
    public Guid FromStageId { get; set; }
    public Guid ToStageId { get; set; }
    public string Action { get; set; } = "";
}

public class WorkflowInstance : Entity, ITenantScoped
{
    public Guid TenantId { get; set; }  // Guid.Empty = platform-level workflow (e.g. tenant registration)
    public Guid DefinitionId { get; set; }
    public WorkflowDefinition Definition { get; set; } = null!;
    public string SubjectType { get; set; } = "";
    public string SubjectId { get; set; } = "";
    public string Title { get; set; } = "";
    public string? Summary { get; set; }
    public Guid CurrentStageId { get; set; }
    public WorkflowStage CurrentStage { get; set; } = null!;
    public string Status { get; set; } = InstanceStatus.InProgress;
    public string? StartedBy { get; set; }
    public DateTime? CompletedAt { get; set; }
    public List<WorkflowApproval> History { get; set; } = [];
}

/// <summary>One row per action taken on an instance: the workflow history.</summary>
public class WorkflowApproval : Entity, ITenantScoped
{
    public Guid TenantId { get; set; }
    public Guid InstanceId { get; set; }
    public string FromStage { get; set; } = "";
    public string ToStage { get; set; } = "";
    public string Action { get; set; } = "";
    public Guid? ActorId { get; set; }
    public string? ActorName { get; set; }
    public string? Comment { get; set; }
    public DateTime OccurredAt { get; set; }
}
