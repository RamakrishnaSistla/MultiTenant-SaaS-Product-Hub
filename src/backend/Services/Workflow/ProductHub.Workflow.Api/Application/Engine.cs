using System.Text.Json;
using FluentValidation;
using Microsoft.EntityFrameworkCore;
using ProductHub.BuildingBlocks.Domain;
using ProductHub.BuildingBlocks.Messaging;
using ProductHub.BuildingBlocks.Tenancy;
using ProductHub.Workflow.Api.Domain;
using ProductHub.Workflow.Api.Infrastructure;

namespace ProductHub.Workflow.Api.Application;

public record ActionRequest(string? Comment);
public record StartInstanceRequest(string DefinitionCode, string SubjectType, string SubjectId, string Title, string? Summary);
public record StageRequest(string Name, string AssignedRole, bool IsInitial, bool IsTerminal, string? Outcome);
public record TransitionRequest(string From, string Action, string To);
public record CreateDefinitionRequest(string Code, string Name, string Description, List<StageRequest> Stages, List<TransitionRequest> Transitions);

public class StartInstanceValidator : AbstractValidator<StartInstanceRequest>
{
    public StartInstanceValidator()
    {
        RuleFor(x => x.DefinitionCode).NotEmpty();
        RuleFor(x => x.SubjectType).NotEmpty().MaximumLength(100);
        RuleFor(x => x.SubjectId).NotEmpty().MaximumLength(100);
        RuleFor(x => x.Title).NotEmpty().MaximumLength(300);
    }
}

public class CreateDefinitionValidator : AbstractValidator<CreateDefinitionRequest>
{
    static readonly string[] RolesAllowed = ["PlatformAdmin", "TenantAdmin", "TenantUser"];
    public CreateDefinitionValidator()
    {
        RuleFor(x => x.Code).NotEmpty().MaximumLength(100).Matches("^[a-z0-9-]+$");
        RuleFor(x => x.Name).NotEmpty().MaximumLength(200);
        RuleFor(x => x.Stages).NotEmpty();
        RuleFor(x => x).Custom((d, c) =>
        {
            if (d.Stages is null || d.Transitions is null) return;
            if (d.Stages.Count(s => s.IsInitial) != 1) c.AddFailure("Stages", "Exactly one initial stage is required.");
            if (!d.Stages.Any(s => s.IsTerminal)) c.AddFailure("Stages", "At least one terminal stage is required.");
            if (d.Stages.Select(s => s.Name).Distinct(StringComparer.OrdinalIgnoreCase).Count() != d.Stages.Count) c.AddFailure("Stages", "Stage names must be unique.");
            foreach (var s in d.Stages)
            {
                if (s.IsTerminal && s.Outcome is not ("Approved" or "Rejected")) c.AddFailure("Stages", $"Terminal stage '{s.Name}' needs an Outcome of Approved or Rejected.");
                if (!s.IsTerminal && !RolesAllowed.Contains(s.AssignedRole)) c.AddFailure("Stages", $"Stage '{s.Name}' needs an assigned role.");
            }
            var names = d.Stages.Select(s => s.Name).ToHashSet(StringComparer.OrdinalIgnoreCase);
            foreach (var t in d.Transitions)
                if (!names.Contains(t.From) || !names.Contains(t.To) || string.IsNullOrWhiteSpace(t.Action)) c.AddFailure("Transitions", $"Invalid transition '{t.From}' -[{t.Action}]-> '{t.To}'.");
        });
    }
}

/// <summary>The reusable workflow engine: start an instance of a definition, then move it along transitions.</summary>
public class WorkflowEngine(WorkflowDbContext db, ITenantContext ctx)
{
    public async Task<WorkflowInstance> StartAsync(string definitionCode, string subjectType, string subjectId, string title, string? summary, Guid tenantId, CancellationToken ct)
    {
        var def = await db.Definitions.Include(d => d.Stages).FirstOrDefaultAsync(d => d.Code == definitionCode && d.IsActive, ct)
                  ?? throw AppException.NotFound($"Workflow definition '{definitionCode}'");

        var existing = await db.Instances.IgnoreQueryFilters().FirstOrDefaultAsync(i => i.DefinitionId == def.Id && i.SubjectType == subjectType && i.SubjectId == subjectId, ct);
        if (existing is not null) return existing; // idempotent: one instance per subject

        var initial = def.Stages.Single(s => s.IsInitial);
        var inst = new WorkflowInstance
        {
            TenantId = tenantId, DefinitionId = def.Id, SubjectType = subjectType, SubjectId = subjectId, Title = title, Summary = summary,
            CurrentStageId = initial.Id, StartedBy = ctx.UserName ?? "system"
        };
        db.Instances.Add(inst);
        db.Approvals.Add(new WorkflowApproval
        {
            TenantId = tenantId, InstanceId = inst.Id, FromStage = "(start)", ToStage = initial.Name, Action = "start",
            ActorId = ctx.UserId, ActorName = ctx.UserName ?? "system", OccurredAt = DateTime.UtcNow
        });
        db.Audit("Workflow.Started", nameof(WorkflowInstance), inst.Id.ToString(), $"{def.Code}: {title}", tenantId);
        await db.SaveChangesAsync(ct);
        return inst;
    }

    public async Task<WorkflowInstance> ActAsync(Guid instanceId, string action, string? comment, CancellationToken ct)
    {
        var inst = await db.Instances.Include(i => i.CurrentStage).Include(i => i.Definition).ThenInclude(d => d.Stages)
                       .Include(i => i.Definition).ThenInclude(d => d.Transitions)
                       .FirstOrDefaultAsync(i => i.Id == instanceId, ct) ?? throw AppException.NotFound("Workflow instance");
        if (inst.Status != InstanceStatus.InProgress) throw AppException.Rule($"This workflow is already {inst.Status}.");
        if (ctx.Role != inst.CurrentStage.AssignedRole) throw AppException.Forbidden($"Only the {inst.CurrentStage.AssignedRole} role can act at stage '{inst.CurrentStage.Name}'.");

        var t = inst.Definition.Transitions.FirstOrDefault(x => x.FromStageId == inst.CurrentStageId && x.Action.Equals(action, StringComparison.OrdinalIgnoreCase))
                ?? throw AppException.Rule($"Action '{action}' is not allowed at stage '{inst.CurrentStage.Name}'.");
        var next = inst.Definition.Stages.Single(s => s.Id == t.ToStageId);
        if (next.Outcome == InstanceStatus.Rejected && string.IsNullOrWhiteSpace(comment)) throw AppException.Rule("A reason is required to reject.");

        db.Approvals.Add(new WorkflowApproval
        {
            TenantId = inst.TenantId, InstanceId = inst.Id, FromStage = inst.CurrentStage.Name, ToStage = next.Name, Action = t.Action,
            ActorId = ctx.UserId, ActorName = ctx.UserName, Comment = comment, OccurredAt = DateTime.UtcNow
        });
        inst.CurrentStageId = next.Id; inst.CurrentStage = next;

        if (next.IsTerminal)
        {
            inst.Status = next.Outcome!; inst.CompletedAt = DateTime.UtcNow;
            PublishCompletion(inst, comment);
        }
        db.Audit($"Workflow.{t.Action}", nameof(WorkflowInstance), inst.Id.ToString(), $"{inst.Title}: {comment}", inst.TenantId);
        await db.SaveChangesAsync(ct);
        return inst;
    }

    private void PublishCompletion(WorkflowInstance inst, string? comment)
    {
        if (inst.SubjectType != Codes.TenantRegistrationSubject || !Guid.TryParse(inst.SubjectId, out var regId)) return;
        var actor = ctx.UserName ?? "unknown";
        if (inst.Status == InstanceStatus.Approved) db.Publish(new TenantRegistrationApproved(regId, actor, comment));
        else db.Publish(new TenantRegistrationRejected(regId, actor, comment ?? "Rejected"));
    }
}

public class RegistrationSubmittedHandler(WorkflowEngine engine) : IEventHandler<TenantRegistrationSubmitted>
{
    public async Task HandleAsync(TenantRegistrationSubmitted m, EventEnvelope env, CancellationToken ct) =>
        await engine.StartAsync(Codes.TenantRegistration, Codes.TenantRegistrationSubject, m.RegistrationId.ToString(),
            $"Register tenant: {m.OrganizationName}", JsonSerializer.Serialize(m, EventJson.Options), Guid.Empty, ct);
}
