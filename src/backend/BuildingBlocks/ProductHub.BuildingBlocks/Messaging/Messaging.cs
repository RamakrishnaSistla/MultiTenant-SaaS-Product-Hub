using System.Net.Http.Json;
using System.Text.Json;
using Azure.Identity;
using Azure.Messaging.ServiceBus;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using ProductHub.BuildingBlocks.Domain;
using ProductHub.BuildingBlocks.Persistence;
using ProductHub.BuildingBlocks.Tenancy;

namespace ProductHub.BuildingBlocks.Messaging;

public interface IEventHandler<in TEvent> where TEvent : IIntegrationEvent
{
    Task HandleAsync(TEvent message, EventEnvelope envelope, CancellationToken ct);
}

/// <summary>Sends an envelope to the other services. Throwing means "try again later".</summary>
public interface IEventTransport
{
    Task SendAsync(EventEnvelope envelope, CancellationToken ct);
}

public record MessagingOptions
{
    public string ServiceName { get; set; } = "";
    public string Provider { get; set; } = "InProcess"; // InProcess | Http | ServiceBus
    public string[] Subscribers { get; set; } = [];
    public string InternalKey { get; set; } = "dev-internal-key";
    public int OutboxPollMs { get; set; } = 1500;
    public int MaxAttempts { get; set; } = 8;
    public string? ServiceBusConnectionString { get; set; }
    public string? ServiceBusNamespace { get; set; }
    public string Topic { get; set; } = "events";
}

/// <summary>Registry of type name -> handler invoker for this service.</summary>
public class EventHandlerRegistry
{
    private readonly Dictionary<string, (Type Handler, Func<IServiceProvider, EventEnvelope, CancellationToken, Task> Invoke)> _map = [];

    public void Add<TEvent, THandler>() where TEvent : IIntegrationEvent where THandler : class, IEventHandler<TEvent>
    {
        _map[typeof(TEvent).Name] = (typeof(THandler), (sp, env, ct) =>
        {
            var msg = JsonSerializer.Deserialize<TEvent>(env.Payload, EventJson.Options)!;
            return sp.GetRequiredService<IEventHandler<TEvent>>().HandleAsync(msg, env, ct);
        });
    }

    public bool TryGet(string type, out (Type Handler, Func<IServiceProvider, EventEnvelope, CancellationToken, Task> Invoke) h) => _map.TryGetValue(type, out h);
}

/// <summary>
/// Receives an envelope and runs the matching handler exactly-once-effectively:
/// the ProcessedMessages "inbox" row and the handler's changes commit in one transaction.
/// </summary>
public class EventDispatcher(IServiceProvider root, EventHandlerRegistry registry, ILogger<EventDispatcher> log)
{
    public async Task DispatchAsync(EventEnvelope env, CancellationToken ct)
    {
        if (!registry.TryGet(env.Type, out var h)) return; // not interested

        using var scope = root.CreateScope();
        var sp = scope.ServiceProvider;
        sp.GetRequiredService<TenantContext>().UseSystem();
        var db = sp.GetRequiredService<ServiceDbContext>();
        var name = h.Handler.Name;

        var strategy = db.Database.CreateExecutionStrategy();
        await strategy.ExecuteAsync(async () =>
        {
            if (await db.ProcessedMessages.AnyAsync(p => p.EventId == env.EventId && p.Handler == name, ct))
            {
                log.LogInformation("Skipping duplicate {Type} {EventId}", env.Type, env.EventId);
                return;
            }
            await using var tx = await db.Database.BeginTransactionAsync(ct);
            await h.Invoke(sp, env, ct);
            db.ProcessedMessages.Add(new ProcessedMessage { EventId = env.EventId, Handler = name, ProcessedAt = DateTime.UtcNow });
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            log.LogInformation("Handled {Type} {EventId}", env.Type, env.EventId);
        });
    }
}

/// <summary>Process-local broker used by automated tests: several services hosted in one process.</summary>
public static class InProcessBroker
{
    private static readonly List<(string Service, Func<EventEnvelope, CancellationToken, Task> Handler)> Subs = [];
    private static readonly object Gate = new();
    public static void Register(string service, Func<EventEnvelope, CancellationToken, Task> handler) { lock (Gate) { Subs.RemoveAll(s => s.Service == service); Subs.Add((service, handler)); } }
    public static void Reset() { lock (Gate) Subs.Clear(); }
    public static async Task SendAsync(string from, EventEnvelope env, CancellationToken ct)
    {
        List<(string Service, Func<EventEnvelope, CancellationToken, Task> Handler)> targets;
        lock (Gate) targets = Subs.Where(s => s.Service != from).ToList();
        foreach (var t in targets) await t.Handler(env, ct);
    }
}

public class InProcessTransport(MessagingOptions o) : IEventTransport
{
    public Task SendAsync(EventEnvelope e, CancellationToken ct) => InProcessBroker.SendAsync(o.ServiceName, e, ct);
}

public class HttpTransport(MessagingOptions o, IHttpClientFactory http) : IEventTransport
{
    public async Task SendAsync(EventEnvelope e, CancellationToken ct)
    {
        var client = http.CreateClient("events");
        foreach (var url in o.Subscribers)
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, $"{url.TrimEnd('/')}/internal/events") { Content = JsonContent.Create(e, options: EventJson.Options) };
            req.Headers.Add("X-Internal-Key", o.InternalKey);
            using var res = await client.SendAsync(req, ct);
            res.EnsureSuccessStatusCode();
        }
    }
}

public class ServiceBusTransport(MessagingOptions o, ServiceBusClient client) : IEventTransport, IAsyncDisposable
{
    private readonly ServiceBusSender _sender = client.CreateSender(o.Topic);
    public async Task SendAsync(EventEnvelope e, CancellationToken ct)
    {
        var msg = new ServiceBusMessage(JsonSerializer.Serialize(e, EventJson.Options))
        {
            MessageId = e.EventId.ToString(), // enables duplicate detection on the topic
            Subject = e.Type,
            ContentType = "application/json"
        };
        msg.ApplicationProperties["sender"] = o.ServiceName;
        await _sender.SendMessageAsync(msg, ct);
    }
    public ValueTask DisposeAsync() => _sender.DisposeAsync();
}

/// <summary>Polls the outbox, sends with exponential back-off, and marks poisoned messages Failed (dead-letter).</summary>
public class OutboxDispatcher(IServiceProvider root, IEventTransport transport, MessagingOptions o, ILogger<OutboxDispatcher> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            try { await ProcessBatchAsync(ct); }
            catch (Exception ex) when (ex is not OperationCanceledException) { log.LogWarning(ex, "Outbox batch failed"); }
            try { await Task.Delay(o.OutboxPollMs, ct); } catch (OperationCanceledException) { }
        }
    }

    public async Task ProcessBatchAsync(CancellationToken ct)
    {
        using var scope = root.CreateScope();
        scope.ServiceProvider.GetRequiredService<TenantContext>().UseSystem();
        var db = scope.ServiceProvider.GetRequiredService<ServiceDbContext>();
        var now = DateTime.UtcNow;
        var batch = await db.Outbox.Where(m => m.Status == "Pending" && m.NextAttemptAt <= now).OrderBy(m => m.CreatedAt).Take(20).ToListAsync(ct);

        foreach (var m in batch)
        {
            try
            {
                var env = JsonSerializer.Deserialize<EventEnvelope>(m.Envelope, EventJson.Options)!;
                await transport.SendAsync(env, ct);
                m.Status = "Sent"; m.SentAt = DateTime.UtcNow; m.Error = null;
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                m.Attempts++;
                m.Error = ex.Message.Length > 500 ? ex.Message[..500] : ex.Message;
                if (m.Attempts >= o.MaxAttempts) { m.Status = "Failed"; log.LogError(ex, "Outbox message {Id} ({Type}) dead-lettered", m.Id, m.Type); }
                else m.NextAttemptAt = DateTime.UtcNow.AddSeconds(Math.Min(300, Math.Pow(2, m.Attempts)));
            }
            await db.SaveChangesAsync(ct);
        }
    }
}

/// <summary>Service Bus consumer: one subscription per service. Failed handlers abandon the message; after MaxDeliveryCount it goes to the dead-letter queue.</summary>
public class ServiceBusConsumer(IServiceProvider sp, MessagingOptions o, EventDispatcher dispatcher, ILogger<ServiceBusConsumer> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        if (o.Provider != "ServiceBus") return;
        var client = sp.GetRequiredService<ServiceBusClient>();
        await using var processor = client.CreateProcessor(o.Topic, o.ServiceName, new ServiceBusProcessorOptions { MaxConcurrentCalls = 4, AutoCompleteMessages = false });
        processor.ProcessMessageAsync += async a =>
        {
            if (a.Message.ApplicationProperties.TryGetValue("sender", out var s) && s as string == o.ServiceName)
            {
                await a.CompleteMessageAsync(a.Message, ct);
                return;
            }
            var env = JsonSerializer.Deserialize<EventEnvelope>(a.Message.Body.ToString(), EventJson.Options)!;
            await dispatcher.DispatchAsync(env, ct);
            await a.CompleteMessageAsync(a.Message, ct);
        };
        processor.ProcessErrorAsync += a => { log.LogError(a.Exception, "Service Bus error in {Source}", a.ErrorSource); return Task.CompletedTask; };
        await processor.StartProcessingAsync(ct);
        try { await Task.Delay(Timeout.Infinite, ct); } catch (OperationCanceledException) { }
        await processor.StopProcessingAsync(CancellationToken.None); // drain in-flight messages on shutdown
    }
}

public class NullTransport : IEventTransport
{
    public Task SendAsync(EventEnvelope envelope, CancellationToken ct) => Task.CompletedTask;
}
public static class MessagingExtensions
{
    public static MessagingBuilder AddMessaging(this IServiceCollection services, IConfiguration config, string serviceName)
    {
        // Options and transport are resolved lazily so that configuration overrides (tests, Azure App Configuration) are honoured.
        services.AddSingleton(sp =>
        {
            var o = sp.GetRequiredService<IConfiguration>().GetSection("Messaging").Get<MessagingOptions>() ?? new MessagingOptions();
            o.ServiceName = serviceName;
            return o;
        });
        var registry = new EventHandlerRegistry();
        services.AddSingleton(registry);
        services.AddSingleton<EventDispatcher>();
        services.AddHttpClient("events").ConfigureHttpClient(c => c.Timeout = TimeSpan.FromSeconds(15));

        services.AddSingleton(sp =>
        {
            var o = sp.GetRequiredService<MessagingOptions>();
            return !string.IsNullOrEmpty(o.ServiceBusConnectionString)
                ? new ServiceBusClient(o.ServiceBusConnectionString)
                : new ServiceBusClient(o.ServiceBusNamespace ?? throw new InvalidOperationException("Messaging:ServiceBusNamespace required"), new DefaultAzureCredential());
        });
        services.AddSingleton<ServiceBusTransport>();
        services.AddSingleton<IEventTransport>(sp => sp.GetRequiredService<MessagingOptions>().Provider switch
        {
            "ServiceBus" => sp.GetRequiredService<ServiceBusTransport>(),
            "Http" => ActivatorUtilities.CreateInstance<HttpTransport>(sp),
            "None" => new NullTransport(),
            _ => ActivatorUtilities.CreateInstance<InProcessTransport>(sp)
        });
        services.AddHostedService<ServiceBusConsumer>();
        services.AddSingleton<OutboxDispatcher>();
        services.AddHostedService(sp => sp.GetRequiredService<OutboxDispatcher>());
        return new MessagingBuilder(services, registry);
    }

    public static WebApplication UseMessaging(this WebApplication app)
    {
        var o = app.Services.GetRequiredService<MessagingOptions>();
        var dispatcher = app.Services.GetRequiredService<EventDispatcher>();
        if (o.Provider == "InProcess") InProcessBroker.Register(o.ServiceName, dispatcher.DispatchAsync);
        if (o.Provider == "Http")
        {
            app.MapPost("/internal/events", async (EventEnvelope env, HttpContext http, CancellationToken ct) =>
            {
                if (http.Request.Headers["X-Internal-Key"] != o.InternalKey) return Results.Unauthorized();
                await dispatcher.DispatchAsync(env, ct);
                return Results.Accepted();
            }).ExcludeFromDescription();
        }
        return app;
    }
}

public class MessagingBuilder(IServiceCollection services, EventHandlerRegistry registry)
{
    public MessagingBuilder Handle<TEvent, THandler>() where TEvent : IIntegrationEvent where THandler : class, IEventHandler<TEvent>
    {
        services.AddScoped<IEventHandler<TEvent>, THandler>();
        registry.Add<TEvent, THandler>();
        return this;
    }
}


