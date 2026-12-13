using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using ProductHub.BuildingBlocks.Messaging;
using ProductHub.BuildingBlocks.Tenancy;

namespace ProductHub.BuildingBlocks.Persistence;

public static class PersistenceExtensions
{
    /// <summary>
    /// Registers the service DbContext. Database:Provider = SqlServer (default; Azure SQL / local container)
    /// or Sqlite (zero-install local development and automated tests).
    /// </summary>
    public static IServiceCollection AddServiceDb<TDb>(this IServiceCollection services, IConfiguration config, string schema)
        where TDb : ServiceDbContext
    {
        services.AddDbContext<TDb>((sp, o) =>
        {
            var cfg = sp.GetRequiredService<IConfiguration>();
            var provider = cfg["Database:Provider"] ?? "SqlServer";
            var cs = cfg.GetConnectionString("Default") ?? throw new InvalidOperationException("ConnectionStrings:Default is required.");
            if (provider.Equals("Sqlite", StringComparison.OrdinalIgnoreCase)) o.UseSqlite(cs);
            else o.UseSqlServer(cs, sql =>
            {
                sql.MigrationsHistoryTable("__EFMigrationsHistory", schema);
                sql.EnableRetryOnFailure(5, TimeSpan.FromSeconds(10), null); // Azure SQL serverless can be paused
            });
        });
        services.AddScoped<ServiceDbContext>(sp => sp.GetRequiredService<TDb>());
        return services;
    }

    /// <summary>Applies EF migrations (SqlServer) or creates the schema (Sqlite), then runs the seed callback.</summary>
    public static async Task InitializeDatabaseAsync<TDb>(this WebApplication app, Func<TDb, IServiceProvider, Task>? seed = null)
        where TDb : ServiceDbContext
    {
        using var scope = app.Services.CreateScope();
        scope.ServiceProvider.GetRequiredService<TenantContext>().UseSystem();
        var db = scope.ServiceProvider.GetRequiredService<TDb>();
        var provider = app.Configuration["Database:Provider"] ?? "SqlServer";

        if (provider.Equals("Sqlite", StringComparison.OrdinalIgnoreCase)) await db.Database.EnsureCreatedAsync();
        else if (app.Configuration.GetValue("Database:AutoMigrate", true))
        {
            // Services share one database (separate schemas). On an empty server they race to CREATE DATABASE;
            // the losers get "already exists" (1801) and simply retry, which then only applies their own schema.
            for (var attempt = 1; ; attempt++)
            {
                try { await db.Database.MigrateAsync(); break; }
                catch (Microsoft.Data.SqlClient.SqlException ex) when (attempt < 5 && ex.Number is 1801 or 2714 or 1205)
                {
                    app.Logger.LogWarning("Migration attempt {Attempt} hit a concurrent-startup conflict ({Number}); retrying", attempt, ex.Number);
                    await Task.Delay(TimeSpan.FromSeconds(2 * attempt));
                }
            }
        }

        if (seed is not null) await seed(db, scope.ServiceProvider);
    }
}

