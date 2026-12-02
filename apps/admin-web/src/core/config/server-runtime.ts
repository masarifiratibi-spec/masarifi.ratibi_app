type ServerEnvironment = Record<string, string | undefined>;

export function validateAdminServerRuntime(
  environment: ServerEnvironment = process.env,
): void {
  const testing = environment.NEXT_PUBLIC_DEPLOYMENT_ENV === "testing";
  if (environment.NODE_ENV !== "production" && !testing) return;
  const clerkSecretPattern = testing
    ? /^sk_test_[A-Za-z0-9_-]{10,}$/
    : /^sk_live_[A-Za-z0-9_-]{10,}$/;
  if (!clerkSecretPattern.test(environment.CLERK_SECRET_KEY ?? ""))
    throw new Error(
      testing
        ? "testing requires a valid Clerk test secret"
        : "production requires a valid Clerk secret",
    );
}
