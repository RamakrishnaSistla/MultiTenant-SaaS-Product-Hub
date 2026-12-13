using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using ProductHub.BuildingBlocks.Domain;
using ProductHub.BuildingBlocks.Security;
using ProductHub.BuildingBlocks.Tenancy;
using ProductHub.BuildingBlocks.Web;
using ProductHub.Workflow.Api.Application;
using ProductHub.Workflow.Api.Domain;
using ProductHub.Workflow.Api.Infrastructure;

namespace ProductHub.Workflow.Api.Api;

public static class Endpoints
{
    static object? Parse(string? json) => string.IsNullOrEmpty(json) ? null : JsonSerializer.Deserialize<JsonElement>(json);

    static object ToDto(WorkflowInstance i, ITenantContext ctx, bool withHistory = false) => new
    {
        i.Id, i.TenantId, definitionCode = i.Definition.Code, definitionName = i.Definition.Name, i.Title, summary = Parse(i.Summary),
        i.SubjectType, i.SubjectId, i.Status, currentStage = i.CurrentStage.Name, assignedRole = i.CurrentStage.AssignedRole,
        i.StartedBy, createdAt = i.CreatedAt, i.CompletedAt,
        canAct = i.Status == InstanceStatus.InProgress && i.CurrentStage.AssignedRole == ctx.Role,
        availableActions = i.Status == InstanceStatus.InProgress && i.CurrentStage.AssignedRole == ctx.Role
            ? i.Definition.Transitions.Where(t => t.FromStageId == i.CurrentStageId).Select(t => t.Action).ToList() : new List<string>(),
        history = withHistory ? i.History.OrderBy(h => h.OccurredAt).Select(h => new { h.FromStage, h.ToStage, h.Action, h.ActorName, h.Comment, h.OccurredAt }).ToList() : null
    };

    static IQueryable<WorkflowInstance> Full(WorkflowDbContext db) =>
        db.Instances.AsNoTracking().AsSplitQuery().Include(i => i.Definition).ThenInclude(d => d.Transitions).Include(i => i.CurrentStage);

    public static void Map(WebApplication app)
    {
        var g = app.MapGroup("/api/workflow").RequireAuthorization().WithTags("Workflow");

        g.MapGet("/definitions", async (WorkflowDbContext db) =>
        {
            var defs = await db.Definitions.AsNoTracking().AsSplitQuery().Include(d => d.Stages).Include(d => d.Transitions).OrderBy(d => d.Name).ToListAsync();
            return defs.Select(d => new
            {
                d.Id, d.Code, d.Name, d.Description, d.Version, d.IsActive,
                stages = d.Stages.OrderBy(s => s.Order).Select(s => new { s.Name, s.Order, s.AssignedRole, s.IsInitial, s.IsTerminal, s.Outcome }),
                transitions = d.Transitions.Select(t => new { from = d.Stages.First(s => s.Id == t.FromStageId).Name, t.Action, to = d.Stages.First(s => s.Id == t.ToStageId).Name })
            });
        });

        g.MapPost("/definitions", async (CreateDefinitionRequest r, WorkflowDbContext db) =>
        {
            if (await db.Definitions.AnyAsync(d => d.Code == r.Code)) throw AppException.Conflict("Definition code already exists.");
            var stages = r.Stages.Select((s, i) => new WorkflowStage { Name = s.Name, Order = i + 1, AssignedRole = s.IsTerminal ? "" : s.AssignedRole, IsInitial = s.IsInitial, IsTerminal = s.IsTerminal, Outcome = s.IsTerminal ? s.Outcome : null }).ToList();
            var def = new WorkflowDefinition { Code = r.Code, Name = r.Name, Description = r.Description ?? "", Stages = stages };
            def.Transitions = r.Transitions.Select(t => new WorkflowTransition
            {
                Action = t.Action.ToLowerInvariant(),
                FromStageId = stages.First(s => s.Name.Equals(t.From, StringComparison.OrdinalIgnoreCase)).Id,
                ToStageId = stages.First(s => s.Name.Equals(t.To, StringComparison.OrdinalIgnoreCase)).Id
            }).ToList();
            db.Definitions.Add(def);
            db.Audit("WorkflowDefinition.Created", nameof(WorkflowDefinition), def.Id.ToString(), def.Code);
            await db.SaveChangesAsync();
            return Results.Created($"/api/workflow/definitions/{def.Id}", new { def.Id, def.Code });
        }).RequireAuthorization(Policies.PlatformAdmin).WithValidation<CreateDefinitionRequest>();

        // Start a workflow for something inside the caller's own tenant.
        g.MapPost("/instances", async (StartInstanceRequest r, ITenantContext ctx, WorkflowEngine engine, WorkflowDbContext db, CancellationToken ct) =>
        {
            if (r.DefinitionCode == Codes.TenantRegistration) throw AppException.Forbidden("This workflow is started by the system.");
            var inst = await engine.StartAsync(r.DefinitionCode, r.SubjectType, r.SubjectId, r.Title, r.Summary is null ? null : JsonSerializer.Serialize(r.Summary), ctx.RequireTenantId(), ct);
            var full = await Full(db).FirstAsync(i => i.Id == inst.Id, ct);
            return Results.Created($"/api/workflow/instances/{inst.Id}", ToDto(full, ctx));
        }).RequireAuthorization(Policies.TenantMember).WithValidation<StartInstanceRequest>();

        g.MapGet("/instances", async (string? status, ITenantContext ctx, WorkflowDbContext db) =>
        {
            var q = Full(db);
            if (!string.IsNullOrEmpty(status)) q = q.Where(i => i.Status == status);
            return (await q.OrderByDescending(i => i.CreatedAt).Take(200).ToListAsync()).Select(i => ToDto(i, ctx));
        });

        // The approval inbox: in-progress items waiting for the caller's role.
        g.MapGet("/instances/inbox", async (ITenantContext ctx, WorkflowDbContext db) =>
        {
            var role = ctx.Role;
            var items = await Full(db).Where(i => i.Status == InstanceStatus.InProgress && i.CurrentStage.AssignedRole == role).OrderBy(i => i.CreatedAt).ToListAsync();
            return items.Select(i => ToDto(i, ctx));
        });

        g.MapGet("/instances/{id:guid}", async (Guid id, ITenantContext ctx, WorkflowDbContext db) =>
        {
            var i = await Full(db).Include(x => x.History).FirstOrDefaultAsync(x => x.Id == id) ?? throw AppException.NotFound("Workflow instance");
            return ToDto(i, ctx, true);
        });

        g.MapPost("/instances/{id:guid}/approve", async (Guid id, ActionRequest r, ITenantContext ctx, WorkflowEngine engine, WorkflowDbContext db, CancellationToken ct) =>
        {
            await engine.ActAsync(id, "approve", r.Comment, ct);
            return ToDto(await Full(db).Include(x => x.History).FirstAsync(x => x.Id == id, ct), ctx, true);
        });

        g.MapPost("/instances/{id:guid}/reject", async (Guid id, ActionRequest r, ITenantContext ctx, WorkflowEngine engine, WorkflowDbContext db, CancellationToken ct) =>
        {
            await engine.ActAsync(id, "reject", r.Comment, ct);
            return ToDto(await Full(db).Include(x => x.History).FirstAsync(x => x.Id == id, ct), ctx, true);
        });

        g.MapPost("/instances/{id:guid}/actions/{action}", async (Guid id, string action, ActionRequest r, ITenantContext ctx, WorkflowEngine engine, WorkflowDbContext db, CancellationToken ct) =>
        {
            await engine.ActAsync(id, action, r.Comment, ct);
            return ToDto(await Full(db).Include(x => x.History).FirstAsync(x => x.Id == id, ct), ctx, true);
        });

        g.MapGet("/stats", async (ITenantContext ctx, WorkflowDbContext db) =>
        {
            var byStatus = await db.Instances.AsNoTracking().GroupBy(i => i.Status).Select(x => new { status = x.Key, count = x.Count() }).ToListAsync();
            var role = ctx.Role;
            var pending = await db.Instances.CountAsync(i => i.Status == InstanceStatus.InProgress && i.CurrentStage.AssignedRole == role);
            return new { byStatus, pendingForMe = pending };
        });
    }
}

