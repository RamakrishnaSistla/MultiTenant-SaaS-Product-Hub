using FluentValidation;
using ProductHub.Product.Api.Domain;

namespace ProductHub.Product.Api.Application;

public record ProductRequest(string Sku, string Name, string Description, Guid CategoryId, decimal Price, int Stock, string Status);
public record CategoryRequest(string Name, string Description, string Color);

public class ProductValidator : AbstractValidator<ProductRequest>
{
    public ProductValidator()
    {
        RuleFor(x => x.Sku).NotEmpty().MaximumLength(50).Matches("^[A-Za-z0-9._-]+$").WithMessage("SKU may contain letters, digits, '.', '_' and '-'.");
        RuleFor(x => x.Name).NotEmpty().MaximumLength(200);
        RuleFor(x => x.Description).MaximumLength(2000);
        RuleFor(x => x.CategoryId).NotEmpty();
        RuleFor(x => x.Price).GreaterThanOrEqualTo(0);
        RuleFor(x => x.Stock).GreaterThanOrEqualTo(0);
        RuleFor(x => x.Status).Must(s => ProductStatus.All.Contains(s)).WithMessage("Status must be Draft, Active or Archived.");
    }
}

public class CategoryValidator : AbstractValidator<CategoryRequest>
{
    public CategoryValidator()
    {
        RuleFor(x => x.Name).NotEmpty().MaximumLength(100);
        RuleFor(x => x.Description).MaximumLength(300);
        RuleFor(x => x.Color).Matches("^#[0-9a-fA-F]{6}$");
    }
}
