using ProductHub.BuildingBlocks.Infrastructure;
using ProductHub.BuildingBlocks.Messaging;
using ProductHub.BuildingBlocks.Persistence;
using ProductHub.BuildingBlocks.Security;
using ProductHub.BuildingBlocks.Web;
using ProductHub.Identity.Api.Api;
using ProductHub.Identity.Api.Application;
using ProductHub.Identity.Api.Infrastructure;

const string ServiceName = "identity";
var builder = WebApplication.CreateBuilder(args);
builder.AddProductHubDefaults(ServiceName, typeof(Program).Assembly);
builder.Services.AddServiceDb<IdentityDbContext>(builder.Configuration, "identity");
builder.Services.AddDbHealth<IdentityDbContext>();
builder.Services.AddScoped<DbMembershipResolver>();
builder.Services.AddScoped<IMembershipResolver>(sp => sp.GetRequiredService<DbMembershipResolver>());
builder.Services.AddMessaging(builder.Configuration, ServiceName)
    .Handle<TenantProvisioningCompleted, ProvisioningHandler>()
    .Handle<TenantActivated, TenantProjectionHandlers>()
    .Handle<TenantStatusChanged, TenantProjectionHandlers>()
    .Handle<TenantSubscriptionChanged, TenantProjectionHandlers>();

var app = builder.Build();
app.UseProductHubDefaults("Identity Service", "api/identity");
app.UseMessaging();
Endpoints.Map(app);

await app.InitializeDatabaseAsync<IdentityDbContext>((db, sp) => IdentitySeed.SeedAsync(db, sp.GetRequiredService<IConfiguration>()));
app.Run();



