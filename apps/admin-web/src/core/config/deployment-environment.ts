export type DeploymentEnvironment =
  "production" | "staging" | "testing" | "development" | "unknown";

export function resolveDeploymentEnvironment(
  configured?: string,
  hostname?: string,
): DeploymentEnvironment {
  if (
    configured === "production" ||
    configured === "staging" ||
    configured === "testing" ||
    configured === "development"
  )
    return configured;
  const host = hostname?.toLowerCase();
  if (host === "admin.testing.masarifiratibi.com") return "testing";
  if (host === "localhost" || host === "127.0.0.1" || host === "[::1]")
    return "development";
  if (host === "staging.masarifiratibi.com") return "staging";
  if (host === "masarifiratibi.com" || host === "www.masarifiratibi.com")
    return "production";
  return "unknown";
}
