using System.Reflection;
using System.Text.Json;
using System.Text.Json.Serialization;
using Azure.Identity;
using Azure.Monitor.OpenTelemetry.AspNetCore;
using FluentValidation;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using ProductHub.BuildingBlocks.Domain;
using ProductHub.BuildingBlocks.Infrastructure;
using ProductHub.BuildingBlocks.Persistence;
using ProductHub.BuildingBlocks.Security;
using ProductHub.BuildingBlocks.Tenancy;

namespace ProductHub.BuildingBlocks.Web;

public class ApiExceptionHandler(ILogger<ApiExceptionHandler> log) : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(HttpContext http, Exception ex, CancellationToken ct)
    {
        var (status, title) = ex switch
        {
            AppException a => (a.StatusCode, a.Title),
            TenantIsolationException => (403, "Tenant isolation violation"),
            ValidationException => (400, "Validation failed"),
            BadHttpRequestException => (400, "Bad request"),
            _ => (500, "Unexpected error")
        };
        if (status >= 500) log.LogError(ex, "Unhandled exception"); else log.LogWarning("{Title}: {Message}", title, ex.Message);
        http.Response.StatusCode = status;
        await http.Response.WriteAsJsonAsync(new ProblemDetails { Status = status, Title = title, Detail = status >= 500 ? "An unexpected error occurred." : ex.Message }, ct);
        return true;
    }
}

public static class WebExtensions
{
    /// <summary>Registers everything every ProductHub service needs. Call before building the app.</summary>
    public static WebApplicationBuilder AddProductHubDefaults(this WebApplicationBuilder builder, string serviceName, Assembly validatorsAssembly)
    {
        var config = builder.Configuration;

        // Azure App Configuration + Key Vault (managed identity via DefaultAzureCredential). Both optional locally.
        if (config["AppConfig:Endpoint"] is { Length: > 0 } appConfig)
        {
            config.AddAzureAppConfiguration(o => o.Connect(new Uri(appConfig), new DefaultAzureCredential())
                .Select("*").Select("*", serviceName));
        }
        if (config["KeyVault:Uri"] is { Length: > 0 } kv)
            config.AddAzureKeyVault(new Uri(kv), new DefaultAzureCredential());

        var s = builder.Services;
        s.ConfigureHttpJsonOptions(o => o.SerializerOptions.Converters.Add(new JsonStringEnumConverter()));
        s.AddExceptionHandler<ApiExceptionHandler>();
        s.AddProblemDetails();
        s.AddOpenApi();
        s.AddMemoryCache();
        s.AddHttpClient();
        s.AddHttpContextAccessor();
        s.AddScoped<TenantContext>();
        s.AddScoped<ITenantContext>(sp => sp.GetRequiredService<TenantContext>());
        s.AddScoped<TenantCache>();
        s.AddValidatorsFromAssembly(validatorsAssembly);
        s.AddProductHubAuth(config);
        s.AddSingleton<IEmailSender, LogEmailSender>();
        s.AddSingleton<DevTokenIssuer>();
        s.AddFileStorage(config);
        s.AddHealthChecks();

        var origins = config.GetSection("Cors:Origins").Get<string[]>() ?? [];
        s.AddCors(o => o.AddDefaultPolicy(p => p.WithOrigins(origins).AllowAnyHeader().AllowAnyMethod()));

        if (!string.IsNullOrEmpty(config["APPLICATIONINSIGHTS_CONNECTION_STRING"]))
        {
            s.AddOpenTelemetry().UseAzureMonitor();
        }
        return builder;
    }

    public static WebApplication UseProductHubDefaults(this WebApplication app, string serviceName, string routePrefix)
    {
        app.UseExceptionHandler();
        app.UseCors();
        app.UseAuthentication();
        app.UseAuthorization();
        app.UseMiddleware<TenantContextMiddleware>();

        app.MapOpenApi($"/{routePrefix}/openapi/{{documentName}}.json").AllowAnonymous();
        app.UseSwaggerUI(o =>
        {
            o.RoutePrefix = $"{routePrefix}/docs";
            o.SwaggerEndpoint($"/{routePrefix}/openapi/v1.json", $"{serviceName} API v1");
        });
        app.MapHealthChecks("/health/live", new() { Predicate = _ => false }).AllowAnonymous();
        app.MapHealthChecks("/health/ready").AllowAnonymous();
        app.MapGet($"/{routePrefix}/health", () => Results.Ok(new { service = serviceName, status = "Healthy", time = DateTime.UtcNow })).AllowAnonymous();
        return app;
    }

    public static IHealthChecksBuilder AddDbHealth<TDb>(this IServiceCollection s) where TDb : DbContext =>
        s.AddHealthChecks().AddDbContextCheck<TDb>("database");

    public static RouteHandlerBuilder WithValidation<T>(this RouteHandlerBuilder b) where T : class =>
        b.AddEndpointFilter(async (ctx, next) =>
        {
            var arg = ctx.Arguments.OfType<T>().FirstOrDefault();
            if (arg is null) return Results.ValidationProblem(new Dictionary<string, string[]> { ["body"] = ["Request body is required."] });
            var result = await ctx.HttpContext.RequestServices.GetRequiredService<IValidator<T>>().ValidateAsync(arg);
            return result.IsValid ? await next(ctx) : Results.ValidationProblem(result.ToDictionary());
        });

    public static RouteHandlerBuilder RequirePermission(this RouteHandlerBuilder b, string permission) =>
        b.AddEndpointFilter(async (ctx, next) =>
        {
            var t = ctx.HttpContext.RequestServices.GetRequiredService<ITenantContext>();
            return t.HasPermission(permission) ? await next(ctx) : Results.Problem(statusCode: 403, title: "Forbidden", detail: $"Missing permission '{permission}'.");
        });

    public static IQueryable<T> Page<T>(this IQueryable<T> q, int page, int size) => q.Skip((Math.Max(page, 1) - 1) * size).Take(size);
}

