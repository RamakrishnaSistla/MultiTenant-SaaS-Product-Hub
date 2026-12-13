using Microsoft.EntityFrameworkCore;
using ProductHub.BuildingBlocks.Persistence;
using ProductHub.BuildingBlocks.Tenancy;
using ProductHub.Product.Api.Domain;
using ProductEntity = ProductHub.Product.Api.Domain.Product;

namespace ProductHub.Product.Api.Infrastructure;

public class ProductDbContext(DbContextOptions<ProductDbContext> options, ITenantContext tenant) : TenantProjectionDbContext(options, tenant)
{
    protected override string Schema => "product";
    // Platform admins must NOT see tenant products: PlatformAdminSeesAll stays false.

    public DbSet<ProductCategory> Categories => Set<ProductCategory>();
    public DbSet<ProductEntity> Products => Set<ProductEntity>();

    protected override void OnModelCreating(ModelBuilder mb)
    {
        base.OnModelCreating(mb);
        mb.Entity<ProductCategory>(e =>
        {
            e.Property(x => x.Name).HasMaxLength(100);
            e.Property(x => x.Description).HasMaxLength(300);
            e.Property(x => x.Color).HasMaxLength(20);
            e.HasIndex(x => new { x.TenantId, x.Name }).IsUnique();
        });
        mb.Entity<ProductEntity>(e =>
        {
            e.Property(x => x.Sku).HasMaxLength(50);
            e.Property(x => x.Name).HasMaxLength(200);
            e.Property(x => x.Description).HasMaxLength(2000);
            e.Property(x => x.Price).HasPrecision(12, 2);
            e.Property(x => x.Status).HasMaxLength(20);
            e.Property(x => x.OwnerName).HasMaxLength(200);
            e.Property(x => x.ImagePath).HasMaxLength(300);
            e.Property(x => x.ImageContentType).HasMaxLength(100);
            e.HasOne(x => x.Category).WithMany().HasForeignKey(x => x.CategoryId).OnDelete(DeleteBehavior.Restrict);
            e.HasIndex(x => new { x.TenantId, x.Sku }).IsUnique();
            e.HasIndex(x => new { x.TenantId, x.Status });
            e.HasIndex(x => new { x.TenantId, x.CategoryId });
            e.HasIndex(x => new { x.TenantId, x.Name });
        });
    }
}
