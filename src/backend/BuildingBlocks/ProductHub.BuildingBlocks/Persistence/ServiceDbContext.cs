using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using ProductHub.BuildingBlocks.Domain;
using ProductHub.BuildingBlocks.Messaging;
using ProductHub.BuildingBlocks.Tenancy;

namespace ProductHub.BuildingBlocks.Persistence;

/// <summary>
/// Base DbContext for every service. Provides:
///  - EF Core global query filters on every <see cref="ITenantScoped"/> entity,
///  - tenant stamping and cross-tenant write protection on SaveChanges,
///  - audit columns, an audit log helper, and a transactional outbox + inbox.
/// Each service owns its own schema; services never read each other's tables.
/// </summary>
public abstract class ServiceDbContext(DbContextOptions options, ITenantContext tenant) : DbContext(options)
{
    public ITenantContext Tenant { get; } = tenant;
    protected abstract string Schema { get; }

    /// <summary>Services whose data is platform-level (tenants, workflows) let platform admins read across tenants.</summary>
    protected virtual bool PlatformAdminSeesAll => false;

    // Referenced from query filters. EF re-evaluates them per DbContext instance.
    public Guid? CurrentTenantId => Tenant.TenantId;
    public bool BypassTenantFilter => Tenant.IsSystem || (PlatformAdminSeesAll && Tenant.IsPlatformAdmin);

    public DbSet<AuditLog> AuditLogs => Set<AuditLog>();
    public DbSet<OutboxMessage> Outbox => Set<OutboxMessage>();
    public DbSet<ProcessedMessage> ProcessedMessages => Set<ProcessedMessage>();

    protected override void OnModelCreating(ModelBuilder mb)
    {
        mb.HasDefaultSchema(Schema);

        mb.Entity<AuditLog>(e =>
        {
            e.Property(x => x.Action).HasMaxLength(100);
            e.Property(x => x.EntityType).HasMaxLength(100);
            e.Property(x => x.EntityId).HasMaxLength(100);
            e.Property(x => x.Actor).HasMaxLength(200);
            e.Property(x => x.Details).HasMaxLength(2000);
            e.HasIndex(x => new { x.TenantId, x.CreatedAt });
        });
        mb.Entity<OutboxMessage>(e =>
        {
            e.Property(x => x.Type).HasMaxLength(100);
            e.Property(x => x.Status).HasMaxLength(20);
            e.HasIndex(x => new { x.Status, x.NextAttemptAt });
        });
        mb.Entity<ProcessedMessage>(e =>
        {
            e.HasKey(x => new { x.EventId, x.Handler });
            e.Property(x => x.Handler).HasMaxLength(200);
        });

        foreach (var type in mb.Model.GetEntityTypes().Select(t => t.ClrType).Where(t => typeof(ITenantScoped).IsAssignableFrom(t)).ToList())
        {
            typeof(ServiceDbContext).GetMethod(nameof(ApplyTenantFilter), System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance)!
                .MakeGenericMethod(type).Invoke(this, [mb]);
            mb.Entity(type).HasIndex(nameof(ITenantScoped.TenantId));
        }
    }

    private void ApplyTenantFilter<T>(ModelBuilder mb) where T : class, ITenantScoped =>
        mb.Entity<T>().HasQueryFilter(e => BypassTenantFilter || e.TenantId == CurrentTenantId);

    /// <summary>Adds an audit record in the same unit of work as the change it describes.</summary>
    public void Audit(string action, string entityType, string? entityId = null, string? details = null, Guid? tenantId = null) =>
        AuditLogs.Add(new AuditLog
        {
            TenantId = tenantId ?? Tenant.TenantId ?? Guid.Empty,
            Action = action,
            EntityType = entityType,
            EntityId = entityId,
            Actor = Tenant.UserName ?? (Tenant.IsSystem ? "system" : "anonymous"),
            Details = details
        });

    /// <summary>Queues an integration event in the transactional outbox (sent after commit by the dispatcher).</summary>
    public void Publish<T>(T payload, Guid? tenantId = null) where T : IIntegrationEvent
    {
        var envelope = new EventEnvelope(Guid.NewGuid(), typeof(T).Name, tenantId, DateTime.UtcNow, JsonSerializer.Serialize(payload, EventJson.Options));
        Outbox.Add(new OutboxMessage
        {
            Id = envelope.EventId,
            Type = envelope.Type,
            Envelope = JsonSerializer.Serialize(envelope, EventJson.Options),
            CreatedAt = DateTime.UtcNow,
            NextAttemptAt = DateTime.UtcNow
        });
    }

    public override int SaveChanges(bool acceptAllChangesOnSuccess)
    {
        Stamp();
        return base.SaveChanges(acceptAllChangesOnSuccess);
    }

    public override Task<int> SaveChangesAsync(bool acceptAllChangesOnSuccess, CancellationToken cancellationToken = default)
    {
        Stamp();
        return base.SaveChangesAsync(acceptAllChangesOnSuccess, cancellationToken);
    }

    private void Stamp()
    {
        var now = DateTime.UtcNow;
        var user = Tenant.UserName ?? (Tenant.IsSystem ? "system" : "anonymous");

        foreach (var entry in ChangeTracker.Entries().ToList())
        {
            if (entry.State is not (EntityState.Added or EntityState.Modified or EntityState.Deleted)) continue;

            if (entry.Entity is Entity e)
            {
                if (entry.State == EntityState.Added) { e.CreatedAt = now; e.CreatedBy ??= user; }
                else if (entry.State == EntityState.Modified) { e.UpdatedAt = now; e.UpdatedBy = user; }
            }

            if (entry.Entity is not ITenantScoped scoped) continue;

            if (entry.State == EntityState.Added)
            {
                if (scoped.TenantId == Guid.Empty && Tenant.TenantId is { } current) scoped.TenantId = current;
                if (!BypassTenantFilter && scoped.TenantId != (Tenant.TenantId ?? Guid.Empty))
                    throw new TenantIsolationException($"Cannot create {entry.Metadata.ClrType.Name} for another tenant.");
            }
            else
            {
                var original = entry.OriginalValues.GetValue<Guid>(nameof(ITenantScoped.TenantId));
                if (!BypassTenantFilter && original != (Tenant.TenantId ?? Guid.Empty))
                    throw new TenantIsolationException($"Cannot modify {entry.Metadata.ClrType.Name} of another tenant.");
                if (entry.State == EntityState.Modified && entry.Property(nameof(ITenantScoped.TenantId)).IsModified && scoped.TenantId != original)
                    throw new TenantIsolationException("TenantId cannot be changed.");
            }
        }
    }
}

/// <summary>For services that keep a local copy of tenant status/plan limits (Identity, Product).</summary>
public abstract class TenantProjectionDbContext(DbContextOptions options, ITenantContext tenant) : ServiceDbContext(options, tenant)
{
    public DbSet<TenantProjection> TenantProjections => Set<TenantProjection>();

    protected override void OnModelCreating(ModelBuilder mb)
    {
        base.OnModelCreating(mb);
        mb.Entity<TenantProjection>(e =>
        {
            e.HasKey(x => x.TenantId);
            e.Property(x => x.Code).HasMaxLength(50);
            e.Property(x => x.Name).HasMaxLength(200);
            e.Property(x => x.Status).HasMaxLength(20);
            e.Property(x => x.PlanCode).HasMaxLength(30);
        });
    }
}

