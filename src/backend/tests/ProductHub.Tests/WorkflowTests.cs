using System.Net;
using System.Net.Http.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using ProductHub.BuildingBlocks.Messaging;
using ProductHub.Tests.Infrastructure;
using ProductHub.Workflow.Api;
using ProductHub.Workflow.Api.Application;
using ProductHub.Workflow.Api.Infrastructure;

namespace ProductHub.Tests;

public class WorkflowTests : IAsyncLifetime
{
    private readonly ServiceFactory<ApiMarker> _factory = new();
    private readonly Guid _a = Guid.NewGuid(), _b = Guid.NewGuid();
    private HttpClient _http = null!;

    public Task InitializeAsync() { _http = _factory.CreateClient(); return Task.CompletedTask; }
    public Task DisposeAsync() { _factory.Dispose(); return Task.CompletedTask; }

    private async Task<Guid> Start(string token, string subject = "doc-1") =>
        (await _http.As(token).PostAsJsonAsync("/api/workflow/instances",
            new { definitionCode = "generic-approval", subjectType = "Document", subjectId = subject, title = "Approve " + subject }).JsonOk()).GetProperty("id").GetGuid();

    [Fact]
    public async Task Both_builtin_definitions_are_seeded_with_stages_and_transitions()
    {
        var defs = await _http.As(TestTokens.TenantAdmin(_a)).GetAsync("/api/workflow/definitions").JsonOk();
        var reg = defs.EnumerateArray().Single(d => d.GetProperty("code").GetString() == "tenant-registration-approval");
        Assert.Equal(3, reg.GetProperty("stages").GetArrayLength());
        Assert.Equal(2, reg.GetProperty("transitions").GetArrayLength());
    }

    [Fact]
    public async Task Tenant_admin_can_approve_and_the_history_is_recorded()
    {
        var admin = TestTokens.TenantAdmin(_a);
        var id = await Start(admin);
        var inbox = await _http.As(admin).GetAsync("/api/workflow/instances/inbox").JsonOk();
        Assert.Single(inbox.EnumerateArray());

        var done = await _http.As(admin).PostAsJsonAsync($"/api/workflow/instances/{id}/approve", new { comment = "looks good" }).JsonOk();
        Assert.Equal("Approved", done.GetProperty("status").GetString());
        var history = done.GetProperty("history").EnumerateArray().Select(h => h.GetProperty("action").GetString()).ToList();
        Assert.Equal(["start", "approve"], history);
        Assert.Empty((await _http.As(admin).GetAsync("/api/workflow/instances/inbox").JsonOk()).EnumerateArray());
    }

    [Fact]
    public async Task Rejection_requires_a_reason_and_completed_workflows_cannot_be_acted_on_again()
    {
        var admin = TestTokens.TenantAdmin(_a);
        var id = await Start(admin);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await _http.As(admin).PostAsJsonAsync($"/api/workflow/instances/{id}/reject", new { comment = "" })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await _http.As(admin).PostAsJsonAsync($"/api/workflow/instances/{id}/reject", new { comment = "missing data" })).StatusCode);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await _http.As(admin).PostAsJsonAsync($"/api/workflow/instances/{id}/approve", new { comment = "x" })).StatusCode);
    }

    [Fact]
    public async Task Only_the_assigned_role_can_act()
    {
        var id = await Start(TestTokens.TenantAdmin(_a));
        Assert.Equal(HttpStatusCode.Forbidden, (await _http.As(TestTokens.TenantUser(_a)).PostAsJsonAsync($"/api/workflow/instances/{id}/approve", new { comment = "x" })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await _http.As(TestTokens.Platform()).PostAsJsonAsync($"/api/workflow/instances/{id}/approve", new { comment = "x" })).StatusCode);
    }

    [Fact]
    public async Task Workflows_are_isolated_between_tenants()
    {
        var idA = await Start(TestTokens.TenantAdmin(_a));
        var adminB = TestTokens.TenantAdmin(_b);

        Assert.Empty((await _http.As(adminB).GetAsync("/api/workflow/instances").JsonOk()).EnumerateArray());
        Assert.Empty((await _http.As(adminB).GetAsync("/api/workflow/instances/inbox").JsonOk()).EnumerateArray());
        Assert.Equal(HttpStatusCode.NotFound, (await _http.As(adminB).GetAsync($"/api/workflow/instances/{idA}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await _http.As(adminB).PostAsJsonAsync($"/api/workflow/instances/{idA}/approve", new { comment = "x" })).StatusCode);
    }

    [Fact]
    public async Task Starting_the_same_subject_twice_returns_the_same_instance()
    {
        var admin = TestTokens.TenantAdmin(_a);
        Assert.Equal(await Start(admin, "same"), await Start(admin, "same"));
    }

    [Fact]
    public async Task Tenants_cannot_start_the_system_owned_registration_workflow()
    {
        var res = await _http.As(TestTokens.TenantAdmin(_a)).PostAsJsonAsync("/api/workflow/instances",
            new { definitionCode = "tenant-registration-approval", subjectType = "TenantRegistration", subjectId = Guid.NewGuid().ToString(), title = "fake" });
        Assert.Equal(HttpStatusCode.Forbidden, res.StatusCode);
    }

    [Fact]
    public async Task Registration_submitted_event_creates_an_instance_for_platform_admins_and_approval_publishes_an_event()
    {
        var regId = Guid.NewGuid();
        var env = new EventEnvelope(Guid.NewGuid(), nameof(TenantRegistrationSubmitted), null, DateTime.UtcNow,
            System.Text.Json.JsonSerializer.Serialize(new TenantRegistrationSubmitted(regId, "Contoso", "Company", "info@contoso.test", "US", "Ann Admin", "ann@contoso.test", "basic"), EventJson.Options));
        await _factory.Services.GetRequiredService<EventDispatcher>().DispatchAsync(env, default);
        await _factory.Services.GetRequiredService<EventDispatcher>().DispatchAsync(env, default); // duplicate delivery

        var platform = TestTokens.Platform();
        var inbox = await _http.As(platform).GetAsync("/api/workflow/instances/inbox").JsonOk();
        Assert.Single(inbox.EnumerateArray());
        Assert.Empty((await _http.As(TestTokens.TenantAdmin(_a)).GetAsync("/api/workflow/instances/inbox").JsonOk()).EnumerateArray());

        var id = inbox[0].GetProperty("id").GetGuid();
        await _http.As(platform).PostAsJsonAsync($"/api/workflow/instances/{id}/approve", new { comment = "ok" }).JsonOk();

        await _factory.WithDbAsync<WorkflowDbContext>(async db =>
        {
            var sent = await db.Outbox.Where(o => o.Type == nameof(TenantRegistrationApproved)).ToListAsync();
            Assert.Single(sent);
            Assert.Contains(regId.ToString(), sent[0].Envelope);
        });
    }

    [Fact]
    public async Task Platform_admin_can_define_a_custom_workflow_and_invalid_definitions_are_rejected()
    {
        var platform = TestTokens.Platform();
        var good = new
        {
            code = "expense-approval", name = "Expense approval", description = "",
            stages = new object[]
            {
                new { name = "Manager review", assignedRole = "TenantAdmin", isInitial = true, isTerminal = false, outcome = (string?)null },
                new { name = "Done", assignedRole = "", isInitial = false, isTerminal = true, outcome = "Approved" }
            },
            transitions = new[] { new { from = "Manager review", action = "approve", to = "Done" } }
        };
        Assert.Equal(HttpStatusCode.Created, (await _http.As(platform).PostAsJsonAsync("/api/workflow/definitions", good)).StatusCode);

        var bad = new { code = "bad", name = "Bad", description = "", stages = new[] { new { name = "Only", assignedRole = "TenantAdmin", isInitial = false, isTerminal = false, outcome = (string?)null } }, transitions = Array.Empty<object>() };
        Assert.Equal(HttpStatusCode.BadRequest, (await _http.As(platform).PostAsJsonAsync("/api/workflow/definitions", bad)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await _http.As(TestTokens.TenantAdmin(_a)).PostAsJsonAsync("/api/workflow/definitions", good)).StatusCode);

        // the new definition is immediately usable by the engine
        var started = await _http.As(TestTokens.TenantAdmin(_a)).PostAsJsonAsync("/api/workflow/instances", new { definitionCode = "expense-approval", subjectType = "Expense", subjectId = "e1", title = "Lunch" });
        Assert.Equal(HttpStatusCode.Created, started.StatusCode);
    }
}

