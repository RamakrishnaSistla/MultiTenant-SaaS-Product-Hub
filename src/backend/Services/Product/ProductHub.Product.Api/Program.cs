using ProductHub.BuildingBlocks.Infrastructure;
using ProductHub.BuildingBlocks.Messaging;
using ProductHub.BuildingBlocks.Persistence;
using ProductHub.BuildingBlocks.Web;
using ProductHub.Product.Api.Api;
using ProductHub.Product.Api.Infrastructure;

const string ServiceName = "product";
var builder = WebApplication.CreateBuilder(args);
builder.AddProductHubDefaults(ServiceName, typeof(Program).Assembly);
builder.Services.AddServiceDb<ProductDbContext>(builder.Configuration, "product");
builder.Services.AddDbHealth<ProductDbContext>();
builder.Services.AddMessaging(builder.Configuration, ServiceName)
    .Handle<TenantActivated, TenantProjectionHandlers>()
    .Handle<TenantStatusChanged, TenantProjectionHandlers>()
    .Handle<TenantSubscriptionChanged, TenantProjectionHandlers>();

var app = builder.Build();
app.UseProductHubDefaults("Product Service", "api/products");
app.UseMessaging();
Endpoints.Map(app);

await app.InitializeDatabaseAsync<ProductDbContext>();
app.Run();




