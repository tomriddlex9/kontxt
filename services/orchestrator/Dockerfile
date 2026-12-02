# Build with repository root as the Docker build context.
FROM golang:1.27.4-alpine AS build
WORKDIR /workspace/services/orchestrator
COPY packages/contracts/gen/go /workspace/packages/contracts/gen/go
COPY services/orchestrator/go.mod services/orchestrator/go.sum ./
RUN go mod download
COPY services/orchestrator .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/orchestrator ./cmd/orchestrator

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /out/orchestrator /orchestrator
# Signed manifests, public keys and synthetic data are mounted by local Compose.
ENV MANIFEST_DIR=/manifests DATA_DIR=/testdata ADDR=:8080
USER nonroot:nonroot
EXPOSE 8080
ENTRYPOINT ["/orchestrator"]
