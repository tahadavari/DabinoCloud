FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY src/Billing.Api/*.csproj src/Billing.Api/packages.lock.json ./src/Billing.Api/
RUN dotnet restore src/Billing.Api/Billing.Api.csproj --locked-mode
COPY src src
RUN dotnet publish src/Billing.Api/Billing.Api.csproj -c Release --no-restore -o /out

FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
RUN mkdir -p /var/lib/billing-keys && chown app:app /var/lib/billing-keys
COPY --from=build /out .
USER app
EXPOSE 8080
ENTRYPOINT ["dotnet", "Billing.Api.dll"]
