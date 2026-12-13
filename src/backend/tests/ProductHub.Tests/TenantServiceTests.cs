using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using ProductHub.BuildingBlocks.Domain;
using ProductHub.BuildingBlocks.Messaging;
using ProductHub.Tenant.Api;
using ProductHub.Tenant.Api.Application;
using ProductHub.Tenant.Api.Domain;
using ProductHub.Tenant.Api.Infrastructure;
using ProductHub.Tests.Infrastructure;

namespace ProductHub.Tests;

public class TenantServiceTests : IAsyncLifetime
{
    private readonly ServiceFactory<ApiMarker> _factory = new();
    private HttpClient _http = null!;

    public Task InitializeAsync() { _http = _factory.CreateClient(); return Task.CompletedTask; }
    public Task DisposeAsync() { _factory.Dispose(); return Task.CompletedTask; }

    private static object Registration(string org = "Contoso", string email = "ann@contoso.test", string plan = "basic", string pwd = "Passw0rd!", bool terms = true) => new
    {
        organizationName = org, organizationType = "Company", businessEmail = "info@" + org.ToLower() + ".test", phone = "555-0100", country = "US",
        addressLine = "1 Main St", city = "Seattle", postalCode = "98101", adminFirstName = "Ann", adminLastName = "Admin", adminEmail = email,
        adminPassword = pwd, planCode = plan, acceptTerms = terms
    };

    private static EventEnvelope Envelope<T>(T payload) where T : IIntegrationEvent =>
        new(Guid.NewGuid(), typeof(T).Name, null, DateTime.UtcNow, JsonSerializer.Serialize(payload, EventJson.Options));

    private Task Dispatch(EventEnvelope e) => _factory.Services.GetRequiredService<EventDispatcher>().DispatchAsync(e, default);

    /// <summary>Walks a registration through submit -> verify -> approve -> admin associated, as the other services would.</summary>
    private async Task<(Guid TenantId, string AdminToken)> ProvisionTenant(string org, string email)
    {
        var created = await _http.As(null).PostAsJsonAsync("/api/tenant/registrations", Registration(org, email)).JsonOk();
        var regId = created.GetProperty("registrationId").GetGuid();
        await _http.PostAsJsonAsync("/api/tenant/registrations/verify", new { registrationId = regId, token = created.GetProperty("devVerificationToken").GetString() }).JsonOk();
        await Dispatch(Envelope(new TenantRegistrationApproved(regId, "platform", "ok")));
        var tenantId = await _factory.AsCallerAsync<TenantDbContext, Guid>(TestTokens.Platform(), db => db.Tenants.Where(t => t.AdminEmail == email).Select(t => t.Id).SingleAsync());
        await Dispatch(Envelope(new TenantAdminAssociated(tenantId, Guid.NewGuid(), email)));
        return (tenantId, TestTokens.TenantAdmin(tenantId));
    }

    [Fact]
    public async Task Registration_input_is_validated()
    {
        Assert.Equal(HttpStatusCode.BadRequest, (await _http.PostAsJsonAsync("/api/tenant/registrations", Registration(terms: false))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await _http.PostAsJsonAsync("/api/tenant/registrations", Registration(pwd: "weak"))).StatusCode);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await _http.PostAsJsonAsync("/api/tenant/registrations", Registration(plan: "platinum"))).StatusCode);
    }

    [Fact]
    public async Task Email_verification_submits_the_registration_for_review_exactly_once()
    {
        var created = await _http.PostAsJsonAsync("/api/tenant/registrations", Registration()).JsonOk();
        var id = created.GetProperty("registrationId").GetGuid();
        var token = created.GetProperty("devVerificationToken").GetString();

        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await _http.PostAsJsonAsync("/api/tenant/registrations/verify", new { registrationId = id, token = "wrong" })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await _http.PostAsJsonAsync("/api/tenant/registrations/verify", new { registrationId = id, token })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await _http.PostAsJsonAsync("/api/tenant/registrations/verify", new { registrationId = id, token })).StatusCode); // idempotent

        var status = await _http.GetAsync($"/api/tenant/registrations/{id}/status").JsonOk();
        Assert.Equal("UnderReview", status.GetProperty("status").GetString());
        await _factory.WithDbAsync<TenantDbContext>(async db => Assert.Equal(1, await db.Outbox.CountAsync(o => o.Type == nameof(TenantRegistrationSubmitted))));
    }

    [Fact]
    public async Task Duplicate_administrator_emails_are_rejected_and_passwords_are_never_stored_in_clear_text()
    {
        await _http.PostAsJsonAsync("/api/tenant/registrations", Registration()).JsonOk();
        Assert.Equal(HttpStatusCode.Conflict, (await _http.PostAsJsonAsync("/api/tenant/registrations", Registration("Other"))).StatusCode);
        await _factory.WithDbAsync<TenantDbContext>(async db =>
        {
            var reg = await db.Registrations.SingleAsync();
            Assert.DoesNotContain("Passw0rd!", reg.AdminPasswordHash);
            Assert.NotEmpty(reg.AdminPasswordHash);
            Assert.NotEqual("", reg.VerificationTokenHash);
        });
    }

    [Fact]
    public async Task Approval_provisions_exactly_one_tenant_even_when_the_event_is_delivered_twice()
    {
        var created = await _http.PostAsJsonAsync("/api/tenant/registrations", Registration()).JsonOk();
        var id = created.GetProperty("registrationId").GetGuid();
        await _http.PostAsJsonAsync("/api/tenant/registrations/verify", new { registrationId = id, token = created.GetProperty("devVerificationToken").GetString() });

        var approved = Envelope(new TenantRegistrationApproved(id, "platform", null));
        await Dispatch(approved);
        await Dispatch(approved);                                                                    // same message again
        await Dispatch(Envelope(new TenantRegistrationApproved(id, "platform", null)));              // different message, same registration

        await _factory.WithDbAsync<TenantDbContext>(async db =>
        {
            Assert.Equal(1, await db.Tenants.CountAsync());
            Assert.Equal(1, await db.Configurations.CountAsync());
            Assert.Equal(1, await db.Subscriptions.CountAsync());
            Assert.Equal(1, await db.Outbox.CountAsync(o => o.Type == nameof(TenantProvisioningCompleted)));
            Assert.Equal("basic", (await db.Subscriptions.SingleAsync()).PlanCode);
        });
    }

    [Fact]
    public async Task Admin_association_activates_the_tenant_and_announces_it()
    {
        var (tenantId, _) = await ProvisionTenant("Contoso", "ann@contoso.test");
        await _factory.WithDbAsync<TenantDbContext>(async db =>
        {
            var t = await db.Tenants.SingleAsync();
            Assert.Equal(TenantStatuses.Active, t.Status);
            Assert.Matches("^CONTOSO-[0-9A-F]{4}$", t.Code);
            Assert.Equal(RegistrationStatus.Completed, (await db.Registrations.SingleAsync()).Status);
            Assert.Equal(1, await db.Outbox.CountAsync(o => o.Type == nameof(TenantActivated)));
        });
        Assert.NotEqual(Guid.Empty, tenantId);
    }

    [Fact]
    public async Task Rejection_records_the_reason_visible_in_status_tracking()
    {
        var created = await _http.PostAsJsonAsync("/api/tenant/registrations", Registration()).JsonOk();
        var id = created.GetProperty("registrationId").GetGuid();
        await _http.PostAsJsonAsync("/api/tenant/registrations/verify", new { registrationId = id, token = created.GetProperty("devVerificationToken").GetString() });
        await Dispatch(Envelope(new TenantRegistrationRejected(id, "platform", "Incomplete documentation")));

        var status = await _http.GetAsync($"/api/tenant/registrations/{id}/status").JsonOk();
        Assert.Equal("Rejected", status.GetProperty("status").GetString());
        Assert.Equal("Incomplete documentation", status.GetProperty("rejectionReason").GetString());
    }

    [Fact]
    public async Task Tenant_self_service_endpoints_only_ever_return_the_callers_tenant()
    {
        var (idA, adminA) = await ProvisionTenant("Contoso", "a@contoso.test");
        var (idB, adminB) = await ProvisionTenant("Fabrikam", "b@fabrikam.test");

        var meA = await _http.As(adminA).GetAsync("/api/tenant/me").JsonOk();
        var meB = await _http.As(adminB).GetAsync("/api/tenant/me").JsonOk();
        Assert.Equal(idA, meA.GetProperty("id").GetGuid());
        Assert.Equal(idB, meB.GetProperty("id").GetGuid());
        Assert.Equal("Contoso", meA.GetProperty("configuration").GetProperty("displayName").GetString());

        var update = await _http.As(adminA).PutAsJsonAsync("/api/tenant/me/settings", new { displayName = "Contoso Ltd", timeZone = "UTC", locale = "en-US", primaryColor = "#112233", supportEmail = "s@contoso.test", allowUserInvitations = false, currency = "EUR" });
        Assert.Equal(HttpStatusCode.OK, update.StatusCode);
        Assert.Equal("Fabrikam", (await _http.As(adminB).GetAsync("/api/tenant/me").JsonOk()).GetProperty("configuration").GetProperty("displayName").GetString());

        // audit trail: each tenant sees only its own entries, the platform sees everything
        var auditA = await _http.As(adminA).GetAsync("/api/tenant/me/audit").JsonOk();
        Assert.All(auditA.GetProperty("items").EnumerateArray(), a => Assert.Equal(idA, a.GetProperty("tenantId").GetGuid()));
        var all = await _http.As(TestTokens.Platform()).GetAsync("/api/tenant/admin/audit").JsonOk();
        Assert.Contains(all.GetProperty("items").EnumerateArray(), a => a.GetProperty("tenantId").GetGuid() == idB);
    }

    [Fact]
    public async Task Subscription_change_is_simulated_published_and_audited()
    {
        var (id, admin) = await ProvisionTenant("Contoso", "a@contoso.test");
        Assert.Equal(HttpStatusCode.OK, (await _http.As(admin).PostAsJsonAsync("/api/tenant/me/subscription", new { planCode = "premium" })).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await _http.As(admin).PostAsJsonAsync("/api/tenant/me/subscription", new { planCode = "premium" })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await _http.As(TestTokens.TenantUser(id)).PostAsJsonAsync("/api/tenant/me/subscription", new { planCode = "free" })).StatusCode);

        var me = await _http.As(admin).GetAsync("/api/tenant/me").JsonOk();
        Assert.Equal("premium", me.GetProperty("subscription").GetProperty("planCode").GetString());
        var history = await _http.As(admin).GetAsync("/api/tenant/me/subscription/history").JsonOk();
        Assert.Equal(2, history.GetArrayLength());
        await _factory.WithDbAsync<TenantDbContext>(async db => Assert.Equal(1, await db.Outbox.CountAsync(o => o.Type == nameof(TenantSubscriptionChanged))));
    }

    [Fact]
    public async Task Platform_endpoints_are_closed_to_tenant_users_and_suspension_publishes_status_changes()
    {
        var (id, admin) = await ProvisionTenant("Contoso", "a@contoso.test");
        Assert.Equal(HttpStatusCode.Forbidden, (await _http.As(admin).GetAsync("/api/tenant/admin/tenants")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await _http.As(admin).PostAsJsonAsync($"/api/tenant/admin/tenants/{id}/suspend", new { reason = "x" })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await _http.As(null).GetAsync("/api/tenant/admin/tenants")).StatusCode);

        var platform = TestTokens.Platform();
        Assert.Equal(HttpStatusCode.OK, (await _http.As(platform).PostAsJsonAsync($"/api/tenant/admin/tenants/{id}/suspend", new { reason = "Unpaid invoice" })).StatusCode);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await _http.As(platform).PostAsJsonAsync($"/api/tenant/admin/tenants/{id}/suspend", new { reason = "again" })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await _http.As(platform).PostAsync($"/api/tenant/admin/tenants/{id}/activate", null)).StatusCode);
        await _factory.WithDbAsync<TenantDbContext>(async db => Assert.Equal(2, await db.Outbox.CountAsync(o => o.Type == nameof(TenantStatusChanged))));

        var list = await _http.As(platform).GetAsync("/api/tenant/admin/tenants?search=Contoso").JsonOk();
        Assert.Equal(1, list.GetProperty("total").GetInt32());
        var dash = await _http.As(platform).GetAsync("/api/tenant/admin/dashboard").JsonOk();
        Assert.Equal(JsonValueKind.Array, dash.GetProperty("tenants").ValueKind);
    }

    [Fact]
    public async Task Plans_are_public_and_manageable_by_platform_admins_only()
    {
        var plans = await _http.GetAsync("/api/tenant/plans").JsonOk();
        Assert.Equal(["free", "basic", "premium"], plans.EnumerateArray().Select(p => p.GetProperty("code").GetString()).ToArray());

        var body = new { code = "enterprise", name = "Enterprise", description = "", monthlyPrice = 499, maxUsers = 500, maxProducts = 100000, features = "product-catalog", isActive = true, sortOrder = 4 };
        Assert.Equal(HttpStatusCode.Forbidden, (await _http.As(TestTokens.TenantAdmin(Guid.NewGuid())).PostAsJsonAsync("/api/tenant/admin/plans", body)).StatusCode);
        Assert.Equal(HttpStatusCode.Created, (await _http.As(TestTokens.Platform()).PostAsJsonAsync("/api/tenant/admin/plans", body)).StatusCode);
        Assert.Equal(4, (await _http.GetAsync("/api/tenant/plans").JsonOk()).GetArrayLength());
    }
}
