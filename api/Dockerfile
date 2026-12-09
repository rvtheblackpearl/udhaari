# syntax=docker/dockerfile:1
# Production image for the Udhaari API: a single static Go binary.
# (Development uses docker/api/Dockerfile with hot reload instead.)

FROM golang:1.27-bookworm AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/app .

FROM gcr.io/distroless/static-debian12:nonroot AS prod
WORKDIR /app
COPY --from=build /out/app /app/app
COPY --from=build /src/public /app/public
ENV SERVER_HOST=0.0.0.0 \
    SERVER_PORT=8000 \
    APP_ENV=production \
    APP_DEBUG=false \
    LOG_CHANNEL=stderr
EXPOSE 8000
ENTRYPOINT ["/app/app"]
