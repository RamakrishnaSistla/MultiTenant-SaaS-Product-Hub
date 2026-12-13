using Microsoft.EntityFrameworkCore;
using ProductHub.BuildingBlocks.Messaging;
using ProductHub.BuildingBlocks.Persistence;
using ProductHub.BuildingBlocks.Web;
using ProductHub.Tenant.Api.Api;
using ProductHub.Tenant.Api.Application;
using ProductHub.Tenant.Api.Infrastructure;

const string ServiceName = "tenant";
var builder = WebApplication.CreateBuilder(args);
builder.AddProductHubDefaults(ServiceName, typeof(Program).Assembly);
builder.Services.AddServiceDb<TenantDbContext>(builder.Configuration, "tenant");
builder.Services.AddDbHealth<TenantDbContext>();
builder.Services.AddMessaging(builder.Configuration, ServiceName)
    .Handle<TenantRegistrationApproved, RegistrationApprovedHandler>()
    .Handle<TenantRegistrationRejected, RegistrationRejectedHandler>()
    .Handle<TenantAdminAssociated, TenantAdminAssociatedHandler>();

var app = builder.Build();
app.UseProductHubDefaults("Tenant Service", "api/tenant");
app.UseMessaging();

var api = app.MapGroup("/api/tenant");
PublicEndpoints.Map(api);
AdminEndpoints.Map(api);
TenantSelfEndpoints.Map(api);

await app.InitializeDatabaseAsync<TenantDbContext>((db, _) => TenantSeed.SeedAsync(db));
app.Run();



