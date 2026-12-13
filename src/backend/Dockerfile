# Builds any of the four services: docker build -f src/backend/Dockerfile --build-arg SERVICE=Tenant src/backend
ARG SERVICE=Tenant

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
ARG SERVICE
WORKDIR /src
COPY Directory.Build.props ./
COPY BuildingBlocks/ProductHub.BuildingBlocks/ProductHub.BuildingBlocks.csproj BuildingBlocks/ProductHub.BuildingBlocks/
COPY Services/${SERVICE}/ProductHub.${SERVICE}.Api/ProductHub.${SERVICE}.Api.csproj Services/${SERVICE}/ProductHub.${SERVICE}.Api/
RUN dotnet restore Services/${SERVICE}/ProductHub.${SERVICE}.Api/ProductHub.${SERVICE}.Api.csproj
COPY BuildingBlocks/ BuildingBlocks/
COPY Services/${SERVICE}/ Services/${SERVICE}/
RUN dotnet publish Services/${SERVICE}/ProductHub.${SERVICE}.Api/ProductHub.${SERVICE}.Api.csproj -c Release -o /app --no-restore /p:UseAppHost=false

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS final
ARG SERVICE
ENV SERVICE_DLL=ProductHub.${SERVICE}.Api.dll \
    ASPNETCORE_URLS=http://+:8080 \
    DOTNET_RUNNING_IN_CONTAINER=true
WORKDIR /app
COPY --from=build /app .
USER $APP_UID
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD [ "dotnet", "--info" ]
ENTRYPOINT ["sh", "-c", "exec dotnet $SERVICE_DLL"]
