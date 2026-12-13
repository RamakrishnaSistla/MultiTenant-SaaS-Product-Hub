using System.Text.RegularExpressions;
using FluentValidation;

namespace ProductHub.Tenant.Api.Application;

public record RegisterTenantRequest(
    string OrganizationName, string OrganizationType, string BusinessEmail, string Phone,
    string Country, string AddressLine, string City, string PostalCode,
    string AdminFirstName, string AdminLastName, string AdminEmail, string AdminPassword,
    string PlanCode, bool AcceptTerms);

public record VerifyEmailRequest(Guid RegistrationId, string Token);
public record DecisionRequest(string? Comment);
public record SuspendRequest(string Reason);
public record ChangePlanRequest(string PlanCode);
public record PlanRequest(string Code, string Name, string Description, decimal MonthlyPrice, int MaxUsers, int MaxProducts, string Features, bool IsActive, int SortOrder);
public record UpdateSettingsRequest(string DisplayName, string TimeZone, string Locale, string PrimaryColor, string SupportEmail, bool AllowUserInvitations, string Currency);

public record PlanDto(Guid Id, string Code, string Name, string Description, decimal MonthlyPrice, int MaxUsers, int MaxProducts, string[] Features, bool IsActive, int SortOrder);

public class RegisterTenantValidator : AbstractValidator<RegisterTenantRequest>
{
    public static readonly string[] OrgTypes = ["Company", "Startup", "NonProfit", "Education", "Government", "Other"];

    public RegisterTenantValidator()
    {
        RuleFor(x => x.OrganizationName).NotEmpty().MaximumLength(200);
        RuleFor(x => x.OrganizationType).Must(t => OrgTypes.Contains(t)).WithMessage("Unknown organization type.");
        RuleFor(x => x.BusinessEmail).NotEmpty().EmailAddress().MaximumLength(256);
        RuleFor(x => x.Phone).NotEmpty().MaximumLength(50);
        RuleFor(x => x.Country).NotEmpty().MaximumLength(100);
        RuleFor(x => x.AddressLine).NotEmpty().MaximumLength(300);
        RuleFor(x => x.City).NotEmpty().MaximumLength(100);
        RuleFor(x => x.PostalCode).NotEmpty().MaximumLength(20);
        RuleFor(x => x.AdminFirstName).NotEmpty().MaximumLength(100);
        RuleFor(x => x.AdminLastName).NotEmpty().MaximumLength(100);
        RuleFor(x => x.AdminEmail).NotEmpty().EmailAddress().MaximumLength(256);
        RuleFor(x => x.AdminPassword).NotEmpty().MinimumLength(8)
            .Must(p => p is not null && Regex.IsMatch(p, "[A-Z]") && Regex.IsMatch(p, "[a-z]") && Regex.IsMatch(p, "[0-9]"))
            .WithMessage("Password needs upper case, lower case and a digit.");
        RuleFor(x => x.PlanCode).NotEmpty();
        RuleFor(x => x.AcceptTerms).Equal(true).WithMessage("You must accept the terms and conditions.");
    }
}

public class VerifyEmailValidator : AbstractValidator<VerifyEmailRequest>
{
    public VerifyEmailValidator() { RuleFor(x => x.RegistrationId).NotEmpty(); RuleFor(x => x.Token).NotEmpty(); }
}

public class SuspendValidator : AbstractValidator<SuspendRequest>
{
    public SuspendValidator() { RuleFor(x => x.Reason).NotEmpty().MaximumLength(500); }
}

public class PlanValidator : AbstractValidator<PlanRequest>
{
    public PlanValidator()
    {
        RuleFor(x => x.Code).NotEmpty().MaximumLength(30).Matches("^[a-z0-9-]+$");
        RuleFor(x => x.Name).NotEmpty().MaximumLength(100);
        RuleFor(x => x.MonthlyPrice).GreaterThanOrEqualTo(0);
        RuleFor(x => x.MaxUsers).GreaterThan(0);
        RuleFor(x => x.MaxProducts).GreaterThan(0);
    }
}

public class SettingsValidator : AbstractValidator<UpdateSettingsRequest>
{
    public SettingsValidator()
    {
        RuleFor(x => x.DisplayName).NotEmpty().MaximumLength(200);
        RuleFor(x => x.TimeZone).NotEmpty().MaximumLength(60);
        RuleFor(x => x.Locale).NotEmpty().MaximumLength(20);
        RuleFor(x => x.PrimaryColor).Matches("^#[0-9a-fA-F]{6}$");
        RuleFor(x => x.SupportEmail).EmailAddress().When(x => !string.IsNullOrEmpty(x.SupportEmail));
        RuleFor(x => x.Currency).NotEmpty().MaximumLength(10);
    }
}

public class ChangePlanValidator : AbstractValidator<ChangePlanRequest>
{
    public ChangePlanValidator() { RuleFor(x => x.PlanCode).NotEmpty(); }
}
