using FluentValidation;

namespace ProductHub.Identity.Api.Application;

public record LoginRequest(string Email, string Password);
public record CreateUserRequest(string Email, string DisplayName, string Role, string Password);
public record UpdateUserRequest(string DisplayName, string Role, bool IsActive);

public class LoginValidator : AbstractValidator<LoginRequest>
{
    public LoginValidator() { RuleFor(x => x.Email).NotEmpty().EmailAddress(); RuleFor(x => x.Password).NotEmpty(); }
}

public class CreateUserValidator : AbstractValidator<CreateUserRequest>
{
    public CreateUserValidator()
    {
        RuleFor(x => x.Email).NotEmpty().EmailAddress().MaximumLength(256);
        RuleFor(x => x.DisplayName).NotEmpty().MaximumLength(200);
        RuleFor(x => x.Role).Must(r => r is "TenantAdmin" or "TenantUser").WithMessage("Role must be TenantAdmin or TenantUser.");
        RuleFor(x => x.Password).NotEmpty().MinimumLength(8);
    }
}

public class UpdateUserValidator : AbstractValidator<UpdateUserRequest>
{
    public UpdateUserValidator()
    {
        RuleFor(x => x.DisplayName).NotEmpty().MaximumLength(200);
        RuleFor(x => x.Role).Must(r => r is "TenantAdmin" or "TenantUser").WithMessage("Role must be TenantAdmin or TenantUser.");
    }
}
