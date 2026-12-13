using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using ProductHub.BuildingBlocks.Messaging;
using ProductHub.Tests.Infrastructure;
using IdentityApi = ProductHub.Identity.Api.ApiMarker;
using ProductApi = ProductHub.Product.Api.ApiMarker;
using TenantApi = ProductHub.Tenant.Api.ApiMarker;
using WorkflowApi = ProductHub.Workflow.Api.ApiMarker;

namespace ProductHub.Tests;

/// <summary>
/// End-to-end onboarding of two tenants across all four services, wired together with the in-process message broker:
/// register -> verify email -> platform approval (workflow) -> provisioning -> admin creation -> activation -> use -> isolation.
/// </summary>
public class OnboardingEndToEndTests : IAsyncLifetime
{
    private ServiceFactory<IdentityApi> _identity = null!;
    private ServiceFactory<TenantApi> _tenant = null!;
    private ServiceFactory<ProductApi> _product = null!;
    private ServiceFactory<WorkflowApi> _workflow = null!;
    private HttpClient _id = null!, _tn = null!, _pr = null!, _wf = null!;

    public Task InitializeAsync()
    {
        InProcessBroker.Reset();
        _identity = new("InProcess"); _tenant = new("InProcess"); _product = new("InProcess"); _workflow = new("InProcess");
        (_id, _tn, _pr, _wf) = (_identity.CreateClient(), _tenant.CreateClient(), _product.CreateClient(), _workflow.CreateClient());
        return Task.CompletedTask;
    }

    public Task DisposeAsync()
    {
        _identity.Dispose(); _tenant.Dispose(); _product.Dispose(); _workflow.Dispose();
        InProcessBroker.Reset();
        return Task.CompletedTask;
    }

    private static object Registration(string org, string adminEmail, string plan = "free") => new
    {
        organizationName = org, organizationType = "Company", businessEmail = $"info@{org.ToLower()}.test", phone = "555-0100", country = "US",
        addressLine = "1 Main St", city = "Seattle", postalCode = "98101", adminFirstName = "Ann", adminLastName = "Admin", adminEmail,
        adminPassword = "Passw0rd!", planCode = plan, acceptTerms = true
    };

    private static async Task<T> Eventually<T>(Func<Task<T>> probe, Func<T, bool> done, string what)
    {
        var deadline = DateTime.UtcNow.AddSeconds(30);
        T value;
        do { value = await probe(); if (done(value)) return value; await Task.Delay(200); } while (DateTime.UtcNow < deadline);
        throw new Xunit.Sdk.XunitException($"Timed out waiting for: {what}");
    }

    private async Task<Guid> Register(string org, string email, string plan = "free")
    {
        var created = await _tn.As(null).PostAsJsonAsync("/api/tenant/registrations", Registration(org, email, plan)).JsonOk();
        var id = created.GetProperty("registrationId").GetGuid();
        await _tn.PostAsJsonAsync("/api/tenant/registrations/verify", new { registrationId = id, token = created.GetProperty("devVerificationToken").GetString() }).JsonOk();
        return id;
    }

    private async Task<string> Login(string email, string password)
    {
        var res = await _id.As(null).PostAsJsonAsync("/api/identity/auth/login", new { email, password });
        return (await res.JsonOk()).GetProperty("accessToken").GetString()!;
    }

    private async Task<string> Status(Guid regId) =>
        (await _tn.GetAsync($"/api/tenant/registrations/{regId}/status").JsonOk()).GetProperty("status").GetString()!;

    [Fact]
    public async Task Two_tenants_onboard_through_approval_and_remain_fully_isolated()
    {
        // 1. Two organizations register and verify their email.
        var contoso = await Register("Contoso", "ann@contoso.test", "basic");
        var fabrikam = await Register("Fabrikam", "bob@fabrikam.test", "free");
        var mallory = await Register("Mallory", "eve@mallory.test");
        Assert.Equal("UnderReview", await Status(contoso));

        // 2. The workflow service opened an approval for each, assigned to the platform administrator.
        var platform = await Login("admin@producthub.local", "Admin#12345");
        var inbox = await Eventually(() => _wf.As(platform).GetAsync("/api/workflow/instances/inbox").JsonOk(), j => j.GetArrayLength() == 3, "3 approvals in the platform inbox");
        string InstanceFor(string org) => inbox.EnumerateArray().Single(i => i.GetProperty("title").GetString()!.Contains(org)).GetProperty("id").GetString()!;

        // 3. Platform admin approves two and rejects one with a reason.
        await _wf.As(platform).PostAsJsonAsync($"/api/workflow/instances/{InstanceFor("Contoso")}/approve", new { comment = "welcome" }).JsonOk();
        await _wf.As(platform).PostAsJsonAsync($"/api/workflow/instances/{InstanceFor("Fabrikam")}/approve", new { comment = "welcome" }).JsonOk();
        await _wf.As(platform).PostAsJsonAsync($"/api/workflow/instances/{InstanceFor("Mallory")}/reject", new { comment = "Could not verify the organization" }).JsonOk();

        // 4. Events flow: approved -> provisioned -> admin created -> activated. Rejected registrations stop.
        await Eventually(() => Status(contoso), s => s == "Completed", "Contoso active");
        await Eventually(() => Status(fabrikam), s => s == "Completed", "Fabrikam active");
        await Eventually(() => Status(mallory), s => s == "Rejected", "Mallory rejected");
        var rejected = await _tn.GetAsync($"/api/tenant/registrations/{mallory}/status").JsonOk();
        Assert.Equal("Could not verify the organization", rejected.GetProperty("rejectionReason").GetString());
        Assert.Equal(HttpStatusCode.Unauthorized, (await _id.As(null).PostAsJsonAsync("/api/identity/auth/login", new { email = "eve@mallory.test", password = "Passw0rd!" })).StatusCode);

        // 5. Each tenant administrator signs in; the token carries the right tenant.
        var contosoAdmin = await Login("ann@contoso.test", "Passw0rd!");
        var fabrikamAdmin = await Login("bob@fabrikam.test", "Passw0rd!");
        var contosoMe = await _tn.As(contosoAdmin).GetAsync("/api/tenant/me").JsonOk();
        var fabrikamMe = await _tn.As(fabrikamAdmin).GetAsync("/api/tenant/me").JsonOk();
        Assert.NotEqual(contosoMe.GetProperty("id").GetGuid(), fabrikamMe.GetProperty("id").GetGuid());
        Assert.Equal("basic", contosoMe.GetProperty("subscription").GetProperty("planCode").GetString());
        Assert.Equal("free", fabrikamMe.GetProperty("subscription").GetProperty("planCode").GetString());

        // 6. Both create products. The Product service learned about the tenants only through events.
        async Task<Guid> Create(string token, string sku, string name)
        {
            var cats = await _pr.As(token).GetAsync("/api/products/categories").JsonOk();
            var res = await _pr.As(token).PostAsJsonAsync("/api/products", new { sku, name, description = "", categoryId = cats[0].GetProperty("id").GetGuid(), price = 10, stock = 5, status = "Active" });
            return (await res.JsonOk()).GetProperty("id").GetGuid();
        }
        var contosoProduct = await Create(contosoAdmin, "CON-1", "Contoso Anvil");
        await Create(contosoAdmin, "CON-2", "Contoso Rocket");
        var fabrikamProduct = await Create(fabrikamAdmin, "FAB-1", "Fabrikam Widget");

        // 7. Complete isolation, across every service.
        var contosoList = await _pr.As(contosoAdmin).GetAsync("/api/products").JsonOk();
        var fabrikamList = await _pr.As(fabrikamAdmin).GetAsync("/api/products").JsonOk();
        Assert.Equal(2, contosoList.GetProperty("total").GetInt32());
        Assert.Equal(1, fabrikamList.GetProperty("total").GetInt32());
        Assert.Equal(HttpStatusCode.NotFound, (await _pr.As(fabrikamAdmin).GetAsync($"/api/products/{contosoProduct}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await _pr.As(contosoAdmin).DeleteAsync($"/api/products/{fabrikamProduct}")).StatusCode);
        var contosoUsers = await _id.As(contosoAdmin).GetAsync("/api/identity/users").JsonOk();
        Assert.Equal(["ann@contoso.test"], contosoUsers.EnumerateArray().Select(u => u.GetProperty("email").GetString()).ToArray());
        Assert.Empty((await _wf.As(contosoAdmin).GetAsync("/api/workflow/instances").JsonOk()).EnumerateArray()); // platform workflows are invisible to tenants

        // 8. Plan entitlements: Free tenants have no product images, Premium upgrade flows through to the Product service.
        Assert.Equal(HttpStatusCode.OK, (await _tn.As(fabrikamAdmin).PostAsJsonAsync("/api/tenant/me/subscription", new { planCode = "premium" })).StatusCode);
        await Eventually(async () => (await _pr.As(fabrikamAdmin).GetAsync("/api/products/summary").JsonOk()).GetProperty("maxProducts").GetInt32(), max => max == 1000, "Fabrikam limit raised");

        // 9. Suspension locks out exactly one tenant.
        var contosoId = contosoMe.GetProperty("id").GetGuid();
        Assert.Equal(HttpStatusCode.OK, (await _tn.As(platform).PostAsJsonAsync($"/api/tenant/admin/tenants/{contosoId}/suspend", new { reason = "Policy violation" })).StatusCode);
        await Eventually(async () => (await _pr.As(contosoAdmin).GetAsync("/api/products")).StatusCode, s => s == HttpStatusCode.Forbidden, "Contoso locked out");
        Assert.Equal(HttpStatusCode.OK, (await _pr.As(fabrikamAdmin).GetAsync("/api/products")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await _id.As(null).PostAsJsonAsync("/api/identity/auth/login", new { email = "ann@contoso.test", password = "Passw0rd!" })).StatusCode);

        // 10. Platform audit shows the full story.
        var audit = await _tn.As(platform).GetAsync("/api/tenant/admin/audit").JsonOk();
        var actions = audit.GetProperty("items").EnumerateArray().Select(a => a.GetProperty("action").GetString()).ToHashSet();
        Assert.Superset(new HashSet<string?> { "Registration.Created", "Registration.EmailVerified", "Tenant.Provisioned", "Tenant.Activated", "Registration.Rejected", "Tenant.Suspended" }, actions);
    }
}

