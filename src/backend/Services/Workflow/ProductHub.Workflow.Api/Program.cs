using ProductHub.BuildingBlocks.Messaging;
using ProductHub.BuildingBlocks.Persistence;
using ProductHub.BuildingBlocks.Web;
using ProductHub.Workflow.Api.Api;
using ProductHub.Workflow.Api.Application;
using ProductHub.Workflow.Api.Infrastructure;

const string ServiceName = "workflow";
var builder = WebApplication.CreateBuilder(args);
builder.AddProductHubDefaults(ServiceName, typeof(Program).Assembly);
builder.Services.AddServiceDb<WorkflowDbContext>(builder.Configuration, "workflow");
builder.Services.AddDbHealth<WorkflowDbContext>();
builder.Services.AddScoped<WorkflowEngine>();
builder.Services.AddMessaging(builder.Configuration, ServiceName)
    .Handle<TenantRegistrationSubmitted, RegistrationSubmittedHandler>();

var app = builder.Build();
app.UseProductHubDefaults("Workflow Service", "api/workflow");
app.UseMessaging();
Endpoints.Map(app);

await app.InitializeDatabaseAsync<WorkflowDbContext>((db, _) => WorkflowSeed.SeedAsync(db));
app.Run();



