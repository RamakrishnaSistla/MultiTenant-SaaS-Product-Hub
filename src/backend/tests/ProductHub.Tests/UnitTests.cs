using Microsoft.AspNetCore.Hosting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using ProductHub.BuildingBlocks.Domain;
using ProductHub.BuildingBlocks.Infrastructure;
using ProductHub.BuildingBlocks.Messaging;
using ProductHub.Tenant.Api.Application;
using ProductHub.Tenant.Api.Infrastructure;
using ProductHub.Tests.Infrastructure;
using TenantApi = ProductHub.Tenant.Api.ApiMarker;

namespace ProductHub.Tests;

public class UnitTests
{
    [Theory]
    [InlineData("Contoso Ltd", "CONTOSOL")]
    [InlineData("a-b c", "ABC")]
    [InlineData("!!!", "TENANT")]
    public void Tenant_codes_are_derived_from_the_organization_name(string name, string prefix)
    {
        var code = TenantCodes.Generate(name);
        Assert.Matches($"^{prefix}-[0-9A-F]{{4}}$", code);
    }

    [Fact]
    public void Verification_tokens_are_random_url_safe_and_stored_hashed()
    {
        var a = Tokens.NewToken(); var b = Tokens.NewToken();
        Assert.NotEqual(a, b);
        Assert.DoesNotContain("+", a); Assert.DoesNotContain("/", a); Assert.DoesNotContain("=", a);
        Assert.Equal(Tokens.Hash(a), Tokens.Hash(a));
        Assert.NotEqual(a, Tokens.Hash(a));
    }

    [Theory]
    [InlineData("Passw0rd!", true)]
    [InlineData("short1A", false)]
    [InlineData("alllowercase1", false)]
    [InlineData("ALLUPPERCASE1", false)]
    [InlineData("NoDigitsHere", false)]
    public void Password_policy(string password, bool valid)
    {
        var result = new RegisterTenantValidator().Validate(new RegisterTenantRequest("Org", "Company", "o@o.test", "1", "US", "a", "c", "1", "A", "B", "a@o.test", password, "free", true));
        Assert.Equal(valid, result.IsValid);
    }

    [Fact]
    public async Task File_storage_partitions_by_tenant_and_blocks_path_traversal()
    {
        var root = Path.Combine(Path.GetTempPath(), "ph-storage-" + Guid.NewGuid().ToString("N"));
        var storage = new LocalFileStorage(root);
        var a = Guid.NewGuid(); var b = Guid.NewGuid();
        await storage.SaveAsync(a, "products/1/image", new MemoryStream([1, 2, 3]), "image/png");

        var opened = await storage.OpenAsync(a, "products/1/image");
        Assert.NotNull(opened);
        opened!.Value.Content.Dispose();
        Assert.Null(await storage.OpenAsync(b, "products/1/image"));
        await Assert.ThrowsAsync<ArgumentException>(() => storage.SaveAsync(a, "../" + b.ToString("N") + "/x", new MemoryStream([1]), "x"));
        await Assert.ThrowsAsync<ArgumentException>(() => storage.SaveAsync(Guid.Empty, "x", new MemoryStream([1]), "x"));
        Directory.Delete(root, true);
    }
}

/// <summary>Reliable messaging: failed sends are retried with back-off, then dead-lettered.</summary>
public class OutboxReliabilityTests
{
    private class FailingTransport : IEventTransport
    {
        public int Calls;
        public Task SendAsync(EventEnvelope e, CancellationToken ct) { Calls++; throw new HttpRequestException("subscriber down"); }
    }

    private class FlakyTransport(int failures) : IEventTransport
    {
        public int Calls;
        public Task SendAsync(EventEnvelope e, CancellationToken ct) { if (++Calls <= failures) throw new HttpRequestException("transient"); return Task.CompletedTask; }
    }

    private static async Task Enqueue(ServiceFactory<TenantApi> f) =>
        await f.WithDbAsync<TenantDbContext>(async db =>
        {
            db.Publish(new TenantStatusChanged(Guid.NewGuid(), "Suspended"));
            await db.SaveChangesAsync();
        });

    private static async Task MakeDue(ServiceFactory<TenantApi> f) =>
        await f.WithDbAsync<TenantDbContext>(async db =>
        {
            foreach (var m in db.Outbox.Where(m => m.Status == "Pending")) m.NextAttemptAt = DateTime.UtcNow.AddSeconds(-1);
            await db.SaveChangesAsync();
        });

    private static ServiceFactory<TenantApi> Build(IEventTransport transport) => new ServiceFactory<TenantApi>("None", b =>
    {
        b.ConfigureAppConfiguration((_, c) => c.AddInMemoryCollection(new Dictionary<string, string?> { ["Messaging:OutboxPollMs"] = "600000", ["Messaging:MaxAttempts"] = "3" }));
        b.ConfigureServices(s => s.AddSingleton<IEventTransport>(transport));
    });

    [Fact]
    public async Task Failed_sends_are_retried_then_marked_failed()
    {
        var transport = new FailingTransport();
        using var f = Build(transport);
        f.CreateClient();
        await Enqueue(f);
        var dispatcher = f.Services.GetRequiredService<OutboxDispatcher>();

        for (var i = 0; i < 3; i++) { await dispatcher.ProcessBatchAsync(default); await MakeDue(f); }

        await f.WithDbAsync<TenantDbContext>(async db =>
        {
            var m = await db.Outbox.SingleAsync();
            Assert.Equal("Failed", m.Status);
            Assert.Equal(3, m.Attempts);
            Assert.Contains("subscriber down", m.Error);
        });
        await dispatcher.ProcessBatchAsync(default);
        Assert.Equal(3, transport.Calls); // dead-lettered messages are not retried again
    }

    [Fact]
    public async Task A_transient_failure_is_retried_until_it_succeeds()
    {
        var transport = new FlakyTransport(failures: 2);
        using var f = Build(transport);
        f.CreateClient();
        await Enqueue(f);
        var dispatcher = f.Services.GetRequiredService<OutboxDispatcher>();

        for (var i = 0; i < 3; i++) { await dispatcher.ProcessBatchAsync(default); await MakeDue(f); }

        await f.WithDbAsync<TenantDbContext>(async db =>
        {
            var m = await db.Outbox.SingleAsync();
            Assert.Equal("Sent", m.Status);
            Assert.Equal(2, m.Attempts);
        });
    }
}



