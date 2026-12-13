using System.Net;
using System.Net.Http.Json;
using System.Net.Http.Headers;
using Microsoft.EntityFrameworkCore;
using ProductHub.BuildingBlocks.Domain;
using ProductHub.Product.Api;
using ProductHub.Product.Api.Domain;
using ProductHub.Product.Api.Infrastructure;
using ProductHub.Tests.Infrastructure;
using ProductEntity = ProductHub.Product.Api.Domain.Product;

namespace ProductHub.Tests;

/// <summary>
/// Demonstration scenario: two different tenants (Contoso and Fabrikam) share one database and one service,
/// and must never see or change each other's data.
/// </summary>
public class ProductTenantIsolationTests : IAsyncLifetime
{
    private readonly ServiceFactory<ApiMarker> _factory = new();
    private readonly Guid _contoso = Guid.NewGuid();
    private readonly Guid _fabrikam = Guid.NewGuid();
    private string _contosoAdmin = "", _fabrikamAdmin = "";
    private HttpClient _http = null!;

    public async Task InitializeAsync()
    {
        _http = _factory.CreateClient();
        await _factory.WithDbAsync<ProductDbContext>(async db =>
        {
            foreach (var (id, code) in new[] { (_contoso, "CONTOSO"), (_fabrikam, "FABRIKAM") })
                db.TenantProjections.Add(new TenantProjection { TenantId = id, Code = code, Name = code, Status = TenantStatuses.Active, PlanCode = "basic", MaxProducts = 100, MaxUsers = 10, Features = "product-catalog,product-images" });
            await db.SaveChangesAsync();
        });
        _contosoAdmin = TestTokens.TenantAdmin(_contoso);
        _fabrikamAdmin = TestTokens.TenantAdmin(_fabrikam);
    }

    public Task DisposeAsync() { _factory.Dispose(); return Task.CompletedTask; }

    private async Task<Guid> CategoryOf(string token) =>
        (await _http.As(token).GetAsync("/api/products/categories").JsonOk()).EnumerateArray().First().GetProperty("id").GetGuid();

    private async Task<Guid> CreateProduct(string token, string sku, string name = "Widget")
    {
        var cat = await CategoryOf(token);
        var res = await _http.As(token).PostAsJsonAsync("/api/products", new { sku, name, description = "d", categoryId = cat, price = 9.5, stock = 3, status = "Active" });
        return (await res.JsonOk()).GetProperty("id").GetGuid();
    }

    [Fact]
    public async Task Each_tenant_only_lists_its_own_products()
    {
        await CreateProduct(_contosoAdmin, "C-1", "Contoso Anvil");
        await CreateProduct(_contosoAdmin, "C-2", "Contoso Hammer");
        await CreateProduct(_fabrikamAdmin, "F-1", "Fabrikam Drill");

        var contoso = await _http.As(_contosoAdmin).GetAsync("/api/products").JsonOk();
        var fabrikam = await _http.As(_fabrikamAdmin).GetAsync("/api/products").JsonOk();

        Assert.Equal(2, contoso.GetProperty("total").GetInt32());
        Assert.Equal(1, fabrikam.GetProperty("total").GetInt32());
        Assert.All(contoso.GetProperty("items").EnumerateArray(), p => Assert.StartsWith("Contoso", p.GetProperty("name").GetString()));
        Assert.Equal("Fabrikam Drill", fabrikam.GetProperty("items")[0].GetProperty("name").GetString());
    }

    [Fact]
    public async Task A_tenant_cannot_read_update_or_delete_another_tenants_product()
    {
        var id = await CreateProduct(_contosoAdmin, "C-1");
        var cat = await CategoryOf(_fabrikamAdmin);

        Assert.Equal(HttpStatusCode.NotFound, (await _http.As(_fabrikamAdmin).GetAsync($"/api/products/{id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await _http.As(_fabrikamAdmin).PutAsJsonAsync($"/api/products/{id}",
            new { sku = "HACK", name = "Hacked", description = "", categoryId = cat, price = 1, stock = 1, status = "Active" })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await _http.As(_fabrikamAdmin).DeleteAsync($"/api/products/{id}")).StatusCode);

        var still = await _http.As(_contosoAdmin).GetAsync($"/api/products/{id}").JsonOk();
        Assert.Equal("Widget", still.GetProperty("name").GetString());
    }

    [Fact]
    public async Task Tenant_id_supplied_by_the_client_is_ignored()
    {
        await CreateProduct(_contosoAdmin, "C-1");
        var request = new HttpRequestMessage(HttpMethod.Get, $"/api/products?tenantId={_contoso}");
        request.Headers.Add("X-Tenant-Id", _contoso.ToString());
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _fabrikamAdmin);

        var body = await (await _http.SendAsync(request)).JsonOk();
        Assert.Equal(0, body.GetProperty("total").GetInt32());
    }

    [Fact]
    public async Task Search_and_filters_never_cross_tenants()
    {
        await CreateProduct(_contosoAdmin, "SHARED-1", "Shared name");
        var res = await _http.As(_fabrikamAdmin).GetAsync("/api/products?q=Shared&status=Active&sort=name").JsonOk();
        Assert.Equal(0, res.GetProperty("total").GetInt32());
    }

    [Fact]
    public async Task A_product_cannot_be_attached_to_another_tenants_category()
    {
        var contosoCategory = await CategoryOf(_contosoAdmin);
        await CategoryOf(_fabrikamAdmin); // seeds fabrikam defaults
        var res = await _http.As(_fabrikamAdmin).PostAsJsonAsync("/api/products", new { sku = "X-1", name = "x", description = "", categoryId = contosoCategory, price = 1, stock = 1, status = "Draft" });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, res.StatusCode);
    }

    [Fact]
    public async Task The_same_sku_is_allowed_in_different_tenants()
    {
        await CreateProduct(_contosoAdmin, "SKU-1");
        await CreateProduct(_fabrikamAdmin, "SKU-1");
        var dup = await _http.As(_contosoAdmin).PostAsJsonAsync("/api/products", new { sku = "SKU-1", name = "dup", description = "", categoryId = await CategoryOf(_contosoAdmin), price = 1, stock = 1, status = "Draft" });
        Assert.Equal(HttpStatusCode.Conflict, dup.StatusCode);
    }

    [Fact]
    public async Task Ef_global_query_filter_hides_other_tenants_rows()
    {
        await CreateProduct(_contosoAdmin, "C-1");
        await CreateProduct(_fabrikamAdmin, "F-1");

        var asFabrikam = await _factory.AsCallerAsync<ProductDbContext, int>(_fabrikamAdmin, db => db.Products.CountAsync());
        var asFabrikamIgnoringFilter = await _factory.AsCallerAsync<ProductDbContext, int>(_fabrikamAdmin, db => db.Products.IgnoreQueryFilters().CountAsync());

        Assert.Equal(1, asFabrikam);
        Assert.Equal(2, asFabrikamIgnoringFilter); // proves the filter (not the data) does the isolating
    }

    [Fact]
    public async Task Ef_save_changes_rejects_writes_into_another_tenant()
    {
        await _factory.AsCallerAsync<ProductDbContext, int>(_fabrikamAdmin, async db =>
        {
            var cat = new ProductCategory { Name = "Sneaky", TenantId = _contoso };
            db.Categories.Add(cat);
            await Assert.ThrowsAsync<TenantIsolationException>(() => db.SaveChangesAsync());
            return 0;
        });
    }

    [Fact]
    public async Task Ef_stamps_the_callers_tenant_on_new_rows()
    {
        var id = await CreateProduct(_contosoAdmin, "C-1");
        await _factory.WithDbAsync<ProductDbContext>(async db =>
        {
            var p = await db.Products.IgnoreQueryFilters().FirstAsync(x => x.Id == id);
            Assert.Equal(_contoso, p.TenantId);
            Assert.NotEqual(default, p.CreatedAt);
            Assert.False(string.IsNullOrEmpty(p.CreatedBy));
        });
    }

    [Fact]
    public async Task Platform_administrators_cannot_browse_tenant_products()
    {
        await CreateProduct(_contosoAdmin, "C-1");
        Assert.Equal(HttpStatusCode.Forbidden, (await _http.As(TestTokens.Platform()).GetAsync("/api/products")).StatusCode);
    }

    [Fact]
    public async Task Platform_usage_endpoint_returns_counts_only()
    {
        await CreateProduct(_contosoAdmin, "C-1");
        await CreateProduct(_contosoAdmin, "C-2");
        var usage = await _http.As(TestTokens.Platform()).GetAsync("/api/products/admin/usage").JsonOk();
        var row = usage.EnumerateArray().Single(u => u.GetProperty("tenantId").GetGuid() == _contoso);
        Assert.Equal(2, row.GetProperty("products").GetInt32());
    }

    [Fact]
    public async Task Product_images_are_stored_per_tenant_and_not_readable_by_others()
    {
        var id = await CreateProduct(_contosoAdmin, "C-1");
        var png = Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==");
        using var form = new MultipartFormDataContent();
        var file = new ByteArrayContent(png); file.Headers.ContentType = new MediaTypeHeaderValue("image/png");
        form.Add(file, "file", "p.png");

        var up = await _http.As(_contosoAdmin).PostAsync($"/api/products/{id}/image", form);
        Assert.Equal(HttpStatusCode.OK, up.StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await _http.As(_contosoAdmin).GetAsync($"/api/products/{id}/image")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await _http.As(_fabrikamAdmin).GetAsync($"/api/products/{id}/image")).StatusCode);
    }

    [Fact]
    public async Task Plan_product_limit_is_enforced_per_tenant()
    {
        await _factory.WithDbAsync<ProductDbContext>(async db =>
        {
            db.TenantProjections.First(p => p.TenantId == _contoso).MaxProducts = 2;
            await db.SaveChangesAsync();
        });
        await CreateProduct(_contosoAdmin, "C-1");
        await CreateProduct(_contosoAdmin, "C-2");
        var cat = await CategoryOf(_contosoAdmin);
        var res = await _http.As(_contosoAdmin).PostAsJsonAsync("/api/products", new { sku = "C-3", name = "n", description = "", categoryId = cat, price = 1, stock = 1, status = "Draft" });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, res.StatusCode);
        // the other tenant is unaffected by Contoso's limit
        await CreateProduct(_fabrikamAdmin, "F-1");
    }

    [Fact]
    public async Task Suspended_tenants_are_locked_out()
    {
        await CreateProduct(_contosoAdmin, "C-1");
        await _factory.WithDbAsync<ProductDbContext>(async db =>
        {
            db.TenantProjections.First(p => p.TenantId == _contoso).Status = TenantStatuses.Suspended;
            await db.SaveChangesAsync();
        });
        Assert.Equal(HttpStatusCode.Forbidden, (await _http.As(_contosoAdmin).GetAsync("/api/products")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await _http.As(_fabrikamAdmin).GetAsync("/api/products")).StatusCode);
    }

    [Fact]
    public async Task Tenant_users_can_list_their_own_products()
    {
        var reader = TestTokens.TenantUser(_contoso);
        Assert.Equal(HttpStatusCode.OK, (await _http.As(reader).GetAsync("/api/products")).StatusCode);
    }

    [Fact]
    public async Task Validation_errors_are_returned_as_problem_details()
    {
        var res = await _http.As(_contosoAdmin).PostAsJsonAsync("/api/products", new { sku = "", name = "", description = "", categoryId = Guid.Empty, price = -1, stock = -1, status = "Nope" });
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
    }
}

