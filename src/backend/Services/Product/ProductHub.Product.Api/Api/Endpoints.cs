using Microsoft.EntityFrameworkCore;
using ProductHub.BuildingBlocks.Domain;
using ProductHub.BuildingBlocks.Infrastructure;
using ProductHub.BuildingBlocks.Security;
using ProductHub.BuildingBlocks.Tenancy;
using ProductHub.BuildingBlocks.Web;
using ProductHub.Product.Api.Application;
using ProductHub.Product.Api.Domain;
using ProductHub.Product.Api.Infrastructure;
using ProductEntity = ProductHub.Product.Api.Domain.Product;

namespace ProductHub.Product.Api.Api;

public static class Endpoints
{
    static readonly (string Name, string Color)[] DefaultCategories = [("General", "#6366f1"), ("Hardware", "#0ea5e9"), ("Software", "#10b981"), ("Services", "#f59e0b")];

    static object ToDto(ProductEntity p) => new
    {
        p.Id, p.Sku, p.Name, p.Description, p.CategoryId, categoryName = p.Category?.Name, categoryColor = p.Category?.Color, p.Price, p.Stock, p.Status,
        p.OwnerUserId, p.OwnerName, hasImage = p.ImagePath != null, createdAt = p.CreatedAt, updatedAt = p.UpdatedAt
    };

    /// <summary>Server-side check, per request: the tenant from the token must exist and be active here.</summary>
    static async ValueTask<object?> RequireActiveTenant(EndpointFilterInvocationContext c, EndpointFilterDelegate next)
    {
        var ctx = c.HttpContext.RequestServices.GetRequiredService<ITenantContext>();
        var db = c.HttpContext.RequestServices.GetRequiredService<ProductDbContext>();
        var tenantId = ctx.RequireTenantId();
        var proj = await db.TenantProjections.AsNoTracking().FirstOrDefaultAsync(p => p.TenantId == tenantId);
        if (proj is null || proj.Status != TenantStatuses.Active)
            return Results.Problem(statusCode: 403, title: "Tenant unavailable", detail: "Your tenant is not active.");
        return await next(c);
    }

    static async Task<List<ProductCategory>> CategoriesAsync(ProductDbContext db, TenantCache cache) =>
        (await cache.GetOrCreateAsync("categories", async () =>
        {
            if (!await db.Categories.AnyAsync())
            {
                db.Categories.AddRange(DefaultCategories.Select(c => new ProductCategory { Name = c.Name, Color = c.Color }));
                await db.SaveChangesAsync();
            }
            return await db.Categories.AsNoTracking().OrderBy(c => c.Name).ToListAsync();
        }))!;

    public static void Map(WebApplication app)
    {
        var g = app.MapGroup("/api/products").RequireAuthorization(Policies.TenantMember).AddEndpointFilter(RequireActiveTenant).WithTags("Products");

        // ---- Categories ----
        g.MapGet("/categories", async (ProductDbContext db, TenantCache cache) =>
            (await CategoriesAsync(db, cache)).Select(c => new { c.Id, c.Name, c.Description, c.Color }))
            .RequirePermission(Permissions.ProductsRead);

        g.MapPost("/categories", async (CategoryRequest r, ProductDbContext db, TenantCache cache) =>
        {
            await CategoriesAsync(db, cache);
            if (await db.Categories.AnyAsync(c => c.Name == r.Name)) throw AppException.Conflict("Category already exists.");
            var c = new ProductCategory { Name = r.Name.Trim(), Description = r.Description ?? "", Color = r.Color };
            db.Categories.Add(c);
            db.Audit("Category.Created", nameof(ProductCategory), c.Id.ToString(), c.Name);
            await db.SaveChangesAsync();
            cache.Remove("categories");
            return Results.Created($"/api/products/categories/{c.Id}", new { c.Id, c.Name, c.Description, c.Color });
        }).WithValidation<CategoryRequest>().RequirePermission(Permissions.ProductsWrite);

        g.MapDelete("/categories/{id:guid}", async (Guid id, ProductDbContext db, TenantCache cache) =>
        {
            var c = await db.Categories.FirstOrDefaultAsync(x => x.Id == id) ?? throw AppException.NotFound("Category");
            if (await db.Products.AnyAsync(p => p.CategoryId == id)) throw AppException.Rule("Category still has products.");
            db.Categories.Remove(c);
            db.Audit("Category.Deleted", nameof(ProductCategory), id.ToString(), c.Name);
            await db.SaveChangesAsync();
            cache.Remove("categories");
            return Results.NoContent();
        }).RequirePermission(Permissions.ProductsWrite);

        // ---- Products ----
        g.MapGet("", async (string? q, Guid? categoryId, string? status, string? sort, int? page, int? pageSize, ProductDbContext db) =>
        {
            var query = db.Products.AsNoTracking().Include(p => p.Category).AsQueryable(); // tenant filter applied by EF
            if (!string.IsNullOrWhiteSpace(q)) query = query.Where(p => p.Name.Contains(q) || p.Sku.Contains(q) || p.Description.Contains(q));
            if (categoryId is { } cid) query = query.Where(p => p.CategoryId == cid);
            if (!string.IsNullOrEmpty(status)) query = query.Where(p => p.Status == status);
            query = sort switch
            {
                "name" => query.OrderBy(p => p.Name),
                "-name" => query.OrderByDescending(p => p.Name),
                "price" => query.OrderBy(p => p.Price),
                "-price" => query.OrderByDescending(p => p.Price),
                "sku" => query.OrderBy(p => p.Sku),
                _ => query.OrderByDescending(p => p.CreatedAt)
            };
            var size = Math.Clamp(pageSize ?? 20, 1, 100);
            var total = await query.CountAsync();
            var items = await query.Page(page ?? 1, size).ToListAsync();
            return new PagedResult<object> { Items = items.Select(ToDto).ToList(), Total = total, Page = page ?? 1, PageSize = size };
        }).RequirePermission(Permissions.ProductsRead);

        g.MapGet("/{id:guid}", async (Guid id, ProductDbContext db) =>
            ToDto(await db.Products.AsNoTracking().Include(p => p.Category).FirstOrDefaultAsync(p => p.Id == id) ?? throw AppException.NotFound("Product")))
            .RequirePermission(Permissions.ProductsRead);

        g.MapPost("", async (ProductRequest r, ITenantContext ctx, ProductDbContext db) =>
        {
            var tenantId = ctx.RequireTenantId();
            var proj = await db.TenantProjections.AsNoTracking().FirstAsync(p => p.TenantId == tenantId);
            if (await db.Products.CountAsync() >= proj.MaxProducts)
                throw AppException.Rule($"Your {proj.PlanCode} plan allows up to {proj.MaxProducts} products. Upgrade your subscription to add more.");
            if (!await db.Categories.AnyAsync(c => c.Id == r.CategoryId)) throw AppException.Rule("Unknown category."); // category must be in the same tenant
            if (await db.Products.AnyAsync(p => p.Sku == r.Sku)) throw AppException.Conflict($"SKU '{r.Sku}' already exists.");

            var p = new ProductEntity
            {
                Sku = r.Sku.Trim(), Name = r.Name.Trim(), Description = r.Description ?? "", CategoryId = r.CategoryId, Price = r.Price, Stock = r.Stock,
                Status = r.Status, OwnerUserId = ctx.UserId ?? Guid.Empty, OwnerName = ctx.UserName ?? ""
            };
            db.Products.Add(p);
            db.Audit("Product.Created", nameof(ProductEntity), p.Id.ToString(), $"{p.Sku} {p.Name}");
            await db.SaveChangesAsync();
            return Results.Created($"/api/products/{p.Id}", ToDto(await db.Products.Include(x => x.Category).FirstAsync(x => x.Id == p.Id)));
        }).WithValidation<ProductRequest>().RequirePermission(Permissions.ProductsWrite);

        g.MapPut("/{id:guid}", async (Guid id, ProductRequest r, ProductDbContext db) =>
        {
            var p = await db.Products.FirstOrDefaultAsync(x => x.Id == id) ?? throw AppException.NotFound("Product");
            if (!await db.Categories.AnyAsync(c => c.Id == r.CategoryId)) throw AppException.Rule("Unknown category.");
            if (await db.Products.AnyAsync(x => x.Sku == r.Sku && x.Id != id)) throw AppException.Conflict($"SKU '{r.Sku}' already exists.");
            (p.Sku, p.Name, p.Description, p.CategoryId, p.Price, p.Stock, p.Status) = (r.Sku.Trim(), r.Name.Trim(), r.Description ?? "", r.CategoryId, r.Price, r.Stock, r.Status);
            db.Audit("Product.Updated", nameof(ProductEntity), id.ToString(), $"{p.Sku} {p.Name}");
            await db.SaveChangesAsync();
            return ToDto(await db.Products.Include(x => x.Category).FirstAsync(x => x.Id == id));
        }).WithValidation<ProductRequest>().RequirePermission(Permissions.ProductsWrite);

        g.MapDelete("/{id:guid}", async (Guid id, ITenantContext ctx, ProductDbContext db, IFileStorage files) =>
        {
            var p = await db.Products.FirstOrDefaultAsync(x => x.Id == id) ?? throw AppException.NotFound("Product");
            if (p.ImagePath is not null) await files.DeleteAsync(ctx.RequireTenantId(), p.ImagePath);
            db.Products.Remove(p);
            db.Audit("Product.Deleted", nameof(ProductEntity), id.ToString(), $"{p.Sku} {p.Name}");
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).RequirePermission(Permissions.ProductsWrite);

        // ---- Images (Blob Storage, partitioned by tenant; requires the 'product-images' plan feature) ----
        g.MapPost("/{id:guid}/image", async (Guid id, IFormFile file, ITenantContext ctx, ProductDbContext db, IFileStorage files) =>
        {
            var tenantId = ctx.RequireTenantId();
            var proj = await db.TenantProjections.AsNoTracking().FirstAsync(p => p.TenantId == tenantId);
            if (!proj.Features.Split(',').Contains("product-images")) throw AppException.Rule("Product images are not included in your plan.");
            if (file.Length is 0 or > 2_000_000) throw AppException.Rule("Image must be between 1 byte and 2 MB.");
            if (file.ContentType is not ("image/png" or "image/jpeg" or "image/webp")) throw AppException.Rule("Only PNG, JPEG or WebP images are allowed.");

            var p = await db.Products.FirstOrDefaultAsync(x => x.Id == id) ?? throw AppException.NotFound("Product");
            var path = $"products/{id:N}/image";
            await using (var s = file.OpenReadStream()) await files.SaveAsync(tenantId, path, s, file.ContentType);
            p.ImagePath = path; p.ImageContentType = file.ContentType;
            db.Audit("Product.ImageUploaded", nameof(ProductEntity), id.ToString());
            await db.SaveChangesAsync();
            return Results.Ok(new { hasImage = true });
        }).DisableAntiforgery().RequirePermission(Permissions.ProductsWrite);

        g.MapGet("/{id:guid}/image", async (Guid id, ITenantContext ctx, ProductDbContext db, IFileStorage files) =>
        {
            var p = await db.Products.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id) ?? throw AppException.NotFound("Product");
            var blob = p.ImagePath is null ? null : await files.OpenAsync(ctx.RequireTenantId(), p.ImagePath);
            return blob is null ? Results.NotFound() : Results.File(blob.Value.Content, blob.Value.ContentType);
        }).RequirePermission(Permissions.ProductsRead);

        // ---- Dashboard ----
        g.MapGet("/summary", async (ProductDbContext db, ITenantContext ctx) =>
        {
            var proj = await db.TenantProjections.AsNoTracking().FirstAsync(p => p.TenantId == ctx.TenantId);
            var byStatus = await db.Products.GroupBy(p => p.Status).Select(x => new { status = x.Key, count = x.Count() }).ToListAsync();
            var byCategory = await db.Products.GroupBy(p => p.Category.Name).Select(x => new { category = x.Key, count = x.Count() }).ToListAsync();
            var total = byStatus.Sum(x => x.count);
            var value = await db.Products.Where(p => p.Status == ProductStatus.Active).SumAsync(p => (decimal?)p.Price * p.Stock) ?? 0;
            var recent = await db.Products.AsNoTracking().Include(p => p.Category).OrderByDescending(p => p.CreatedAt).Take(5).ToListAsync();
            return new { total, maxProducts = proj.MaxProducts, planCode = proj.PlanCode, inventoryValue = value, byStatus, byCategory, recent = recent.Select(ToDto) };
        }).RequirePermission(Permissions.ProductsRead);

        // ---- Platform usage (counts only; platform admins never see tenant product data) ----
        app.MapGet("/api/products/admin/usage", async (ProductDbContext db) =>
            await db.Products.IgnoreQueryFilters().AsNoTracking().GroupBy(p => p.TenantId).Select(x => new { tenantId = x.Key, products = x.Count() }).ToListAsync())
            .RequireAuthorization(Policies.PlatformAdmin).WithTags("Platform");
    }
}
