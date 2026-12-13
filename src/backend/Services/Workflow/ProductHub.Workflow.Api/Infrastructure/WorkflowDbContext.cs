using Microsoft.EntityFrameworkCore;
using ProductHub.BuildingBlocks.Domain;
using ProductHub.BuildingBlocks.Persistence;
using ProductHub.BuildingBlocks.Tenancy;
using ProductHub.Workflow.Api.Domain;

namespace ProductHub.Workflow.Api.Infrastructure;

public class WorkflowDbContext(DbContextOptions<WorkflowDbContext> options, ITenantContext tenant) : ServiceDbContext(options, tenant)
{
    protected override string Schema => "workflow";
    protected override bool PlatformAdminSeesAll => true;

    public DbSet<WorkflowDefinition> Definitions => Set<WorkflowDefinition>();
    public DbSet<WorkflowStage> Stages => Set<WorkflowStage>();
    public DbSet<WorkflowTransition> Transitions => Set<WorkflowTransition>();
    public DbSet<WorkflowInstance> Instances => Set<WorkflowInstance>();
    public DbSet<WorkflowApproval> Approvals => Set<WorkflowApproval>();

    protected override void OnModelCreating(ModelBuilder mb)
    {
        base.OnModelCreating(mb);

        mb.Entity<WorkflowDefinition>(e =>
        {
            e.Property(x => x.Code).HasMaxLength(100);
            e.Property(x => x.Name).HasMaxLength(200);
            e.Property(x => x.Description).HasMaxLength(500);
            e.HasIndex(x => x.Code).IsUnique();
            e.HasMany(x => x.Stages).WithOne().HasForeignKey(s => s.DefinitionId).OnDelete(DeleteBehavior.Cascade);
            e.HasMany(x => x.Transitions).WithOne().HasForeignKey(s => s.DefinitionId).OnDelete(DeleteBehavior.Cascade);
        });
        mb.Entity<WorkflowStage>(e =>
        {
            e.Property(x => x.Name).HasMaxLength(100);
            e.Property(x => x.AssignedRole).HasMaxLength(50);
            e.Property(x => x.Outcome).HasMaxLength(20);
        });
        mb.Entity<WorkflowTransition>(e =>
        {
            e.Property(x => x.Action).HasMaxLength(50);
            e.HasOne<WorkflowStage>().WithMany().HasForeignKey(x => x.FromStageId).OnDelete(DeleteBehavior.NoAction);
            e.HasOne<WorkflowStage>().WithMany().HasForeignKey(x => x.ToStageId).OnDelete(DeleteBehavior.NoAction);
        });
        mb.Entity<WorkflowInstance>(e =>
        {
            e.Property(x => x.SubjectType).HasMaxLength(100);
            e.Property(x => x.SubjectId).HasMaxLength(100);
            e.Property(x => x.Title).HasMaxLength(300);
            e.Property(x => x.Status).HasMaxLength(20);
            e.Property(x => x.StartedBy).HasMaxLength(200);
            e.HasOne(x => x.Definition).WithMany().HasForeignKey(x => x.DefinitionId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.CurrentStage).WithMany().HasForeignKey(x => x.CurrentStageId).OnDelete(DeleteBehavior.NoAction);
            e.HasMany(x => x.History).WithOne().HasForeignKey(a => a.InstanceId).OnDelete(DeleteBehavior.Cascade);
            e.HasIndex(x => new { x.DefinitionId, x.SubjectType, x.SubjectId }).IsUnique();
            e.HasIndex(x => new { x.TenantId, x.Status });
        });
        mb.Entity<WorkflowApproval>(e =>
        {
            e.Property(x => x.FromStage).HasMaxLength(100);
            e.Property(x => x.ToStage).HasMaxLength(100);
            e.Property(x => x.Action).HasMaxLength(50);
            e.Property(x => x.ActorName).HasMaxLength(200);
            e.Property(x => x.Comment).HasMaxLength(1000);
            e.HasIndex(x => x.InstanceId);
        });
    }
}

public static class WorkflowSeed
{
    public static async Task SeedAsync(WorkflowDbContext db)
    {
        if (!await db.Definitions.AnyAsync(d => d.Code == Codes.TenantRegistration))
            db.Definitions.Add(Build(Codes.TenantRegistration, "Tenant registration approval", "Platform administrators review and approve new tenant registrations.", "PlatformAdmin"));
        if (!await db.Definitions.AnyAsync(d => d.Code == Codes.GenericApproval))
            db.Definitions.Add(Build(Codes.GenericApproval, "Generic approval", "A single-step approval handled by a tenant administrator.", "TenantAdmin"));
        await db.SaveChangesAsync();
    }

    static WorkflowDefinition Build(string code, string name, string desc, string reviewerRole)
    {
        var review = new WorkflowStage { Name = "Under review", Order = 1, AssignedRole = reviewerRole, IsInitial = true };
        var approved = new WorkflowStage { Name = "Approved", Order = 2, IsTerminal = true, Outcome = InstanceStatus.Approved };
        var rejected = new WorkflowStage { Name = "Rejected", Order = 3, IsTerminal = true, Outcome = InstanceStatus.Rejected };
        var def = new WorkflowDefinition { Code = code, Name = name, Description = desc, Stages = [review, approved, rejected] };
        def.Transitions =
        [
            new WorkflowTransition { FromStageId = review.Id, ToStageId = approved.Id, Action = "approve" },
            new WorkflowTransition { FromStageId = review.Id, ToStageId = rejected.Id, Action = "reject" }
        ];
        return def;
    }
}
