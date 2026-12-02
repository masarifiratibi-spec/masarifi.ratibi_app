FROM node:24.16.0-bookworm-slim@sha256:2c87ef9bd3c6a3bd4b472b4bec2ce9d16354b0c574f736c476489d09f560a203 AS build
WORKDIR /workspace/apps/admin-web
COPY apps/admin-web/package.json apps/admin-web/package-lock.json ./
RUN npm install --global npm@11.17.0 --ignore-scripts && npm ci --ignore-scripts --no-audit --no-fund
COPY apps/admin-web ./
COPY packages /workspace/packages
COPY apps/mobile/src/features/legal /workspace/apps/mobile/src/features/legal
COPY apps/api/src/reports/reports.admin.ts apps/api/src/reports/reports.admin-types.ts /workspace/apps/api/src/reports/
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    NEXT_PUBLIC_DEPLOYMENT_ENV=testing \
    NEXT_PUBLIC_DEPLOYMENT_ENVIRONMENT=testing \
    NEXT_PUBLIC_CLIENT_MODE=live \
    NEXT_PUBLIC_ENABLE_MOCKS=false \
    NEXT_PUBLIC_API_URL=https://api.testing.masarifiratibi.com \
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_dHJ1c3R5LXBvc3N1bS04OTYxLmNsZXJrLmFjY291bnRzLmRldiQ
# Only the isolated testing Clerk secret is mounted during validation; it is
# neither a build argument nor an image ENV or copied file.
RUN --mount=type=secret,id=testing_clerk,required=true \
    set -a && . /run/secrets/testing_clerk && set +a && npm run build

# Reuse the locally qualified runtime (including its pinned security overlay).
FROM masarifi-testing-backend:a672cef3
WORKDIR /admin
COPY --from=build --chown=65532:65532 /workspace/apps/admin-web/.next/standalone ./
COPY --from=build --chown=65532:65532 /workspace/apps/admin-web/.next/static ./apps/admin-web/.next/static
COPY --from=build --chown=65532:65532 /workspace/apps/admin-web/public ./apps/admin-web/public
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
HEALTHCHECK NONE
CMD ["/admin/apps/admin-web/server.js"]
