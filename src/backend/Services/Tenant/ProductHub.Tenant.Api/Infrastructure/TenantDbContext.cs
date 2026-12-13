using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using ProductHub.BuildingBlocks.Persistence;
using ProductHub.BuildingBlocks.Tenancy;
using ProductHub.Tenant.Api.Domain;
using TenantEntity = ProductHub.Tenant.Api.Domain.Tenant;

namespace ProductHub.Tenant.Api.Infrastructure;

public class TenantDbContext(DbContextOptions<TenantDbContext> options, ITenantContext tenant) : ServiceDbContext(options, tenant)
{
    protected override string Schema => "tenant";
    protected override bool PlatformAdminSeesAll => true;

    public DbSet<SubscriptionPlan> Plans => Set<SubscriptionPlan>();
    public DbSet<TenantRegistration> Registrations => Set<TenantRegistration>();
    public DbSet<TenantEntity> Tenants => Set<TenantEntity>();
    public DbSet<TenantConfiguration> Configurations => Set<TenantConfiguration>();
    public DbSet<TenantSubscription> Subscriptions => Set<TenantSubscription>();

    protected override void OnModelCreating(ModelBuilder mb)
    {
        base.OnModelCreating(mb);

        mb.Entity<SubscriptionPlan>(e =>
        {
            e.Property(x => x.Code).HasMaxLength(30);
            e.Property(x => x.Name).HasMaxLength(100);
            e.Property(x => x.Description).HasMaxLength(500);
            e.Property(x => x.Features).HasMaxLength(500);
            e.Property(x => x.MonthlyPrice).HasPrecision(10, 2);
            e.HasIndex(x => x.Code).IsUnique();
        });

        mb.Entity<TenantRegistration>(e =>
        {
            e.Property(x => x.OrganizationName).HasMaxLength(200);
            e.Property(x => x.OrganizationType).HasMaxLength(50);
            e.Property(x => x.BusinessEmail).HasMaxLength(256);
            e.Property(x => x.Phone).HasMaxLength(50);
            e.Property(x => x.Country).HasMaxLength(100);
            e.Property(x => x.AddressLine).HasMaxLength(300);
            e.Property(x => x.City).HasMaxLength(100);
            e.Property(x => x.PostalCode).HasMaxLength(20);
            e.Property(x => x.AdminFirstName).HasMaxLength(100);
            e.Property(x => x.AdminLastName).HasMaxLength(100);
            e.Property(x => x.AdminEmail).HasMaxLength(256);
            e.Property(x => x.AdminPasswordHash).HasMaxLength(500);
            e.Property(x => x.PlanCode).HasMaxLength(30);
            e.Property(x => x.Status).HasMaxLength(30);
            e.Property(x => x.VerificationTokenHash).HasMaxLength(100);
            e.Property(x => x.TenantCode).HasMaxLength(50);
            e.Property(x => x.RejectionReason).HasMaxLength(1000);
            e.Property(x => x.DecisionComment).HasMaxLength(1000);
            e.HasIndex(x => x.Status);
            e.HasIndex(x => x.AdminEmail);
        });

        mb.Entity<TenantEntity>(e =>
        {
            e.Property(x => x.Code).HasMaxLength(50);
            e.Property(x => x.Name).HasMaxLength(200);
            e.Property(x => x.OrganizationType).HasMaxLength(50);
            e.Property(x => x.Country).HasMaxLength(100);
            e.Property(x => x.ContactEmail).HasMaxLength(256);
            e.Property(x => x.AdminEmail).HasMaxLength(256);
            e.Property(x => x.Status).HasMaxLength(20);
            e.Property(x => x.SuspensionReason).HasMaxLength(500);
            e.HasIndex(x => x.Code).IsUnique();
            e.HasIndex(x => x.Status);
        });

        mb.Entity<TenantConfiguration>(e =>
        {
            e.Property(x => x.DisplayName).HasMaxLength(200);
            e.Property(x => x.TimeZone).HasMaxLength(60);
            e.Property(x => x.Locale).HasMaxLength(20);
            e.Property(x => x.PrimaryColor).HasMaxLength(20);
            e.Property(x => x.SupportEmail).HasMaxLength(256);
            e.Property(x => x.Currency).HasMaxLength(10);
            e.HasIndex(x => x.TenantId).IsUnique();
            e.HasOne<TenantEntity>().WithMany().HasForeignKey(x => x.TenantId).OnDelete(DeleteBehavior.Cascade);
        });

        mb.Entity<TenantSubscription>(e =>
        {
            e.Property(x => x.PlanCode).HasMaxLength(30);
            e.Property(x => x.Status).HasMaxLength(20);
            e.HasOne(x => x.Plan).WithMany().HasForeignKey(x => x.PlanId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne<TenantEntity>().WithMany().HasForeignKey(x => x.TenantId).OnDelete(DeleteBehavior.Cascade);
            e.HasIndex(x => new { x.TenantId, x.IsCurrent });
        });
    }
}

public static class TenantSeed
{
    public static async Task SeedAsync(TenantDbContext db)
    {
        if (await db.Plans.AnyAsync()) return;
        db.Plans.AddRange(
            new SubscriptionPlan { Code = "free", Name = "Free", Description = "Get started with the essentials.", MonthlyPrice = 0, MaxUsers = 3, MaxProducts = 10, Features = "product-catalog", SortOrder = 1 },
            new SubscriptionPlan { Code = "basic", Name = "Basic", Description = "For growing teams.", MonthlyPrice = 29, MaxUsers = 10, MaxProducts = 100, Features = "product-catalog,product-images,audit-history", SortOrder = 2 },
            new SubscriptionPlan { Code = "premium", Name = "Premium", Description = "Everything, with room to scale.", MonthlyPrice = 99, MaxUsers = 50, MaxProducts = 1000, Features = "product-catalog,product-images,audit-history,advanced-analytics,priority-support", SortOrder = 3 });
        await db.SaveChangesAsync();
    }
}
