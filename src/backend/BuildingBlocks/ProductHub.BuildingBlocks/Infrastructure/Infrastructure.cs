using Azure.Identity;
using Azure.Storage.Blobs;
using Azure.Storage.Blobs.Models;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using ProductHub.BuildingBlocks.Domain;
using ProductHub.BuildingBlocks.Messaging;
using ProductHub.BuildingBlocks.Persistence;
using ProductHub.BuildingBlocks.Tenancy;
using Microsoft.EntityFrameworkCore;

namespace ProductHub.BuildingBlocks.Infrastructure;

public interface IEmailSender
{
    Task SendAsync(string to, string subject, string body, CancellationToken ct = default);
}

/// <summary>Prototype email sender: writes the email to the log. Swap for Azure Communication Services Email in production.</summary>
public class LogEmailSender(ILogger<LogEmailSender> log) : IEmailSender
{
    public Task SendAsync(string to, string subject, string body, CancellationToken ct = default)
    {
        log.LogInformation("EMAIL to={To} subject={Subject}\n{Body}", to, subject, body);
        return Task.CompletedTask;
    }
}

/// <summary>Tenant-partitioned file storage. Every blob path starts with the tenant id, derived from the caller context.</summary>
public interface IFileStorage
{
    Task SaveAsync(Guid tenantId, string path, Stream content, string contentType, CancellationToken ct = default);
    Task<(Stream Content, string ContentType)?> OpenAsync(Guid tenantId, string path, CancellationToken ct = default);
    Task DeleteAsync(Guid tenantId, string path, CancellationToken ct = default);
}

internal static class StoragePath
{
    public static string Build(Guid tenantId, string path)
    {
        if (tenantId == Guid.Empty) throw new ArgumentException("Tenant id required for file storage.");
        var clean = path.Replace('\\', '/').Trim('/');
        if (clean.Split('/').Any(p => p is ".." or "." or "")) throw new ArgumentException("Invalid path.");
        return $"{tenantId:N}/{clean}";
    }
}

public class LocalFileStorage(string root) : IFileStorage
{
    public async Task SaveAsync(Guid tenantId, string path, Stream content, string contentType, CancellationToken ct = default)
    {
        var full = Path.Combine(root, StoragePath.Build(tenantId, path));
        Directory.CreateDirectory(Path.GetDirectoryName(full)!);
        await using (var fs = File.Create(full)) await content.CopyToAsync(fs, ct);
        await File.WriteAllTextAsync(full + ".ct", contentType, ct);
    }

    public Task<(Stream Content, string ContentType)?> OpenAsync(Guid tenantId, string path, CancellationToken ct = default)
    {
        var full = Path.Combine(root, StoragePath.Build(tenantId, path));
        if (!File.Exists(full)) return Task.FromResult<(Stream, string)?>(null);
        var ctype = File.Exists(full + ".ct") ? File.ReadAllText(full + ".ct") : "application/octet-stream";
        return Task.FromResult<(Stream, string)?>((File.OpenRead(full), ctype));
    }

    public Task DeleteAsync(Guid tenantId, string path, CancellationToken ct = default)
    {
        var full = Path.Combine(root, StoragePath.Build(tenantId, path));
        File.Delete(full); File.Delete(full + ".ct");
        return Task.CompletedTask;
    }
}

public class BlobFileStorage(BlobContainerClient container) : IFileStorage
{
    public async Task SaveAsync(Guid tenantId, string path, Stream content, string contentType, CancellationToken ct = default)
    {
        await container.CreateIfNotExistsAsync(cancellationToken: ct);
        await container.GetBlobClient(StoragePath.Build(tenantId, path)).UploadAsync(content, new BlobUploadOptions { HttpHeaders = new BlobHttpHeaders { ContentType = contentType } }, ct);
    }

    public async Task<(Stream Content, string ContentType)?> OpenAsync(Guid tenantId, string path, CancellationToken ct = default)
    {
        var blob = container.GetBlobClient(StoragePath.Build(tenantId, path));
        if (!await blob.ExistsAsync(ct)) return null;
        var res = await blob.DownloadStreamingAsync(cancellationToken: ct);
        return (res.Value.Content, res.Value.Details.ContentType);
    }

    public Task DeleteAsync(Guid tenantId, string path, CancellationToken ct = default) =>
        container.GetBlobClient(StoragePath.Build(tenantId, path)).DeleteIfExistsAsync(cancellationToken: ct);
}

public static class StorageExtensions
{
    public static IServiceCollection AddFileStorage(this IServiceCollection s, IConfiguration config)
    {
        if (config["Storage:BlobEndpoint"] is { Length: > 0 } endpoint)
        {
            var container = new BlobContainerClient(new Uri($"{endpoint.TrimEnd('/')}/{config["Storage:Container"] ?? "tenant-files"}"), new DefaultAzureCredential());
            s.AddSingleton<IFileStorage>(new BlobFileStorage(container));
        }
        else s.AddSingleton<IFileStorage>(new LocalFileStorage(config["Storage:LocalPath"] ?? Path.Combine(Path.GetTempPath(), "producthub-files")));
        return s;
    }
}

/// <summary>Keeps the local TenantProjection table in sync with tenant lifecycle events (used by Identity and Product).</summary>
public class TenantProjectionHandlers(ServiceDbContext db) :
    IEventHandler<TenantActivated>, IEventHandler<TenantStatusChanged>, IEventHandler<TenantSubscriptionChanged>
{
    private TenantProjectionDbContext Db => (TenantProjectionDbContext)db;

    private async Task<TenantProjection> GetOrAdd(Guid id, CancellationToken ct)
    {
        var p = await Db.TenantProjections.FirstOrDefaultAsync(x => x.TenantId == id, ct);
        if (p is null) { p = new TenantProjection { TenantId = id }; Db.TenantProjections.Add(p); }
        p.UpdatedAt = DateTime.UtcNow;
        return p;
    }

    public async Task HandleAsync(TenantActivated m, EventEnvelope e, CancellationToken ct)
    {
        var p = await GetOrAdd(m.TenantId, ct);
        (p.Code, p.Name, p.Status, p.PlanCode, p.MaxProducts, p.MaxUsers, p.Features) = (m.TenantCode, m.TenantName, TenantStatuses.Active, m.PlanCode, m.MaxProducts, m.MaxUsers, m.Features);
        await Db.SaveChangesAsync(ct);
    }

    public async Task HandleAsync(TenantStatusChanged m, EventEnvelope e, CancellationToken ct)
    {
        var p = await GetOrAdd(m.TenantId, ct);
        p.Status = m.Status;
        await Db.SaveChangesAsync(ct);
    }

    public async Task HandleAsync(TenantSubscriptionChanged m, EventEnvelope e, CancellationToken ct)
    {
        var p = await GetOrAdd(m.TenantId, ct);
        (p.PlanCode, p.MaxProducts, p.MaxUsers, p.Features) = (m.PlanCode, m.MaxProducts, m.MaxUsers, m.Features);
        await Db.SaveChangesAsync(ct);
    }
}

