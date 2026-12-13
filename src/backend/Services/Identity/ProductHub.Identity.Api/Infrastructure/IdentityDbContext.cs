using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using ProductHub.BuildingBlocks.Domain;
using ProductHub.BuildingBlocks.Persistence;
using ProductHub.BuildingBlocks.Tenancy;
using ProductHub.Identity.Api.Domain;

namespace ProductHub.Identity.Api.Infrastructure;

public class IdentityDbContext(DbContextOptions<IdentityDbContext> options, ITenantContext tenant) : TenantProjectionDbContext(options, tenant)
{
    protected override string Schema => "identity";
    protected override bool PlatformAdminSeesAll => true;

    public DbSet<Permission> PermissionsSet => Set<Permission>();
    public DbSet<Role> Roles => Set<Role>();
    public DbSet<RolePermission> RolePermissions => Set<RolePermission>();
    public DbSet<User> Users => Set<User>();
    public DbSet<TenantUser> TenantUsers => Set<TenantUser>();

    protected override void OnModelCreating(ModelBuilder mb)
    {
        base.OnModelCreating(mb);

        mb.Entity<Permission>(e =>
        {
            e.ToTable("Permissions");
            e.Property(x => x.Code).HasMaxLength(100);
            e.Property(x => x.Description).HasMaxLength(300);
            e.HasIndex(x => x.Code).IsUnique();
        });
        mb.Entity<Role>(e =>
        {
            e.Property(x => x.Name).HasMaxLength(50);
            e.Property(x => x.Description).HasMaxLength(300);
            e.HasIndex(x => x.Name).IsUnique();
        });
        mb.Entity<RolePermission>(e =>
        {
            e.HasKey(x => new { x.RoleId, x.PermissionId });
            e.HasOne<Role>().WithMany(r => r.Permissions).HasForeignKey(x => x.RoleId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(x => x.Permission).WithMany().HasForeignKey(x => x.PermissionId).OnDelete(DeleteBehavior.Cascade);
        });
        mb.Entity<User>(e =>
        {
            e.Property(x => x.Email).HasMaxLength(256);
            e.Property(x => x.DisplayName).HasMaxLength(200);
            e.Property(x => x.PasswordHash).HasMaxLength(500);
            e.Property(x => x.ExternalId).HasMaxLength(100);
            e.HasIndex(x => x.Email).IsUnique();
            e.HasIndex(x => x.ExternalId);
        });
        mb.Entity<TenantUser>(e =>
        {
            e.HasOne(x => x.User).WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(x => x.Role).WithMany().HasForeignKey(x => x.RoleId).OnDelete(DeleteBehavior.Restrict);
            e.HasIndex(x => x.UserId).IsUnique(); // a user belongs to exactly one tenant in this prototype
            e.HasIndex(x => new { x.TenantId, x.RoleId });
        });
    }
}

public static class IdentitySeed
{
    static readonly Dictionary<string, string[]> RoleMap = new()
    {
        [Roles.PlatformAdmin] = [Permissions.TenantsManage, Permissions.PlansManage, Permissions.WorkflowApprove, Permissions.AuditRead],
        [Roles.TenantAdmin] = [Permissions.ProductsRead, Permissions.ProductsWrite, Permissions.UsersManage, Permissions.SettingsManage, Permissions.SubscriptionManage, Permissions.AuditRead],
        [Roles.TenantUser] = [Permissions.ProductsRead, Permissions.ProductsWrite]
    };

    public static async Task SeedAsync(IdentityDbContext db, IConfiguration config)
    {
        foreach (var code in RoleMap.Values.SelectMany(x => x).Distinct())
            if (!await db.PermissionsSet.AnyAsync(p => p.Code == code)) db.PermissionsSet.Add(new Permission { Code = code, Description = code });
        await db.SaveChangesAsync();

        foreach (var (name, perms) in RoleMap)
        {
            var role = await db.Roles.FirstOrDefaultAsync(r => r.Name == name);
            if (role is null) { role = new Role { Name = name, Description = $"{name} role" }; db.Roles.Add(role); }
            await db.SaveChangesAsync();
            var have = await db.RolePermissions.Where(rp => rp.RoleId == role.Id).Select(rp => rp.Permission.Code).ToListAsync();
            foreach (var code in perms.Except(have))
                db.RolePermissions.Add(new RolePermission { RoleId = role.Id, PermissionId = (await db.PermissionsSet.FirstAsync(p => p.Code == code)).Id });
            await db.SaveChangesAsync();
        }

        var email = (config["Seed:PlatformAdmin:Email"] ?? "admin@producthub.local").ToLowerInvariant();
        if (!await db.Users.AnyAsync(u => u.Email == email))
        {
            var pwd = config["Seed:PlatformAdmin:Password"] ?? "Admin#12345";
            db.Users.Add(new User
            {
                Email = email, DisplayName = "Platform Administrator", IsPlatformAdmin = true,
                PasswordHash = new PasswordHasher<object>().HashPassword(new object(), pwd),
                ExternalId = config["Seed:PlatformAdmin:ExternalId"]
            });
            await db.SaveChangesAsync();
        }
    }
}
