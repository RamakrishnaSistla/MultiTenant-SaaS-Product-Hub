using ProductHub.BuildingBlocks.Domain;

namespace ProductHub.Product.Api.Domain;

public static class ProductStatus
{
    public const string Draft = "Draft";
    public const string Active = "Active";
    public const string Archived = "Archived";
    public static readonly string[] All = [Draft, Active, Archived];
}

public class ProductCategory : Entity, ITenantScoped
{
    public Guid TenantId { get; set; }
    public string Name { get; set; } = "";
    public string Description { get; set; } = "";
    public string Color { get; set; } = "#6366f1";
}

public class Product : Entity, ITenantScoped
{
    public Guid TenantId { get; set; }
    public string Sku { get; set; } = "";
    public string Name { get; set; } = "";
    public string Description { get; set; } = "";
    public Guid CategoryId { get; set; }
    public ProductCategory Category { get; set; } = null!;
    public decimal Price { get; set; }
    public int Stock { get; set; }
    public string Status { get; set; } = ProductStatus.Draft;
    public Guid OwnerUserId { get; set; }
    public string OwnerName { get; set; } = "";
    public string? ImagePath { get; set; }
    public string? ImageContentType { get; set; }
}
