#!/bin/sh
# Writes the nginx OpenTelemetry includes into the directory given as $1 (default
# /etc/nginx/otel). They are empty unless OTEL_EXPORTER_OTLP_ENDPOINT is set, so nginx neither
# loads the module nor traces anything.
#
#   main.conf  loads the module (main context)
#   http.conf  exporter, service name and resource attributes (http context)
#   api.conf   traces the request and passes traceparent upstream (/api locations)
#
# The module exports OTLP over gRPC, so its endpoint is NGINX_OTEL_EXPORTER_ENDPOINT, or else the
# host of OTEL_EXPORTER_OTLP_ENDPOINT on the OTLP gRPC port, 4317.

set -eu

OTEL_CONFIG_DIR=${1:-/etc/nginx/otel}
DEFAULT_SERVICE_NAME=sproot-gateway
OTLP_GRPC_PORT=4317

trim() {
    printf '%s' "$1" | sed 's/^[[:space:]]*//; s/[[:space:]]*$//'
}

is_telemetry_enabled() {
    disabled=$(trim "${OTEL_SDK_DISABLED:-}" | tr '[:upper:]' '[:lower:]')
    [ "$disabled" != "true" ] && [ -n "$(trim "${OTEL_EXPORTER_OTLP_ENDPOINT:-}")" ]
}

# http://collector:4318/ -> collector:4317, https://collector:4318 -> https://collector:4317
grpc_endpoint() {
    explicit=$(trim "${NGINX_OTEL_EXPORTER_ENDPOINT:-}")
    if [ -n "$explicit" ]; then
        printf '%s' "$explicit"
        return
    fi

    endpoint=$(trim "$OTEL_EXPORTER_OTLP_ENDPOINT")
    scheme=
    case "$endpoint" in
        https://*) scheme=https:// ;;
    esac
    host=$(printf '%s' "$endpoint" | sed -E 's#^[a-zA-Z]+://##; s#/.*$##; s#:[0-9]+$##')
    printf '%s%s:%s' "$scheme" "$host" "$OTLP_GRPC_PORT"
}

# Exits when a value would end or break out of a quoted nginx string.
require_safe() {
    case "$1" in
        *'"'*|*'\'*|*';'*|*'{'*|*'}'*)
            printf 'Invalid character in telemetry setting: %s\n' "$1" >&2
            exit 1
            ;;
    esac
}

mkdir -p "$OTEL_CONFIG_DIR"
: >"$OTEL_CONFIG_DIR/main.conf"
: >"$OTEL_CONFIG_DIR/http.conf"
: >"$OTEL_CONFIG_DIR/api.conf"

if ! is_telemetry_enabled; then
    exit 0
fi

service_name=$(trim "${OTEL_SERVICE_NAME:-}")
service_name=${service_name:-$DEFAULT_SERVICE_NAME}
environment_name=$(trim "${NODE_ENV:-}")
endpoint=$(grpc_endpoint)
require_safe "$service_name"
require_safe "$environment_name"
require_safe "$endpoint"

printf 'load_module modules/ngx_otel_module.so;\n' >"$OTEL_CONFIG_DIR/main.conf"

{
    printf 'otel_exporter {\n    endpoint "%s";\n}\n' "$endpoint"
    printf 'otel_service_name "%s";\n' "$service_name"
    if [ -n "$environment_name" ]; then
        printf 'otel_resource_attr deployment.environment.name "%s";\n' "$environment_name"
    fi
    # Streams that stay open for as long as a page does; the server does not trace them either.
    cat <<'EOF'
map $uri $sproot_otel_trace {
    ~^/api/v2/system/logs/stream/?$ off;
    ~^/api/v2/camera/[^/]+/stream/?$ off;
    default on;
}
EOF
} >"$OTEL_CONFIG_DIR/http.conf"

cat >"$OTEL_CONFIG_DIR/api.conf" <<'EOF'
otel_trace $sproot_otel_trace;
otel_trace_context propagate;
otel_span_name "$request_method /api";
otel_span_attr http.route /api;
otel_span_attr tls.protocol.version $ssl_protocol;
otel_span_attr sproot.gateway.upstream_response_time $upstream_response_time;
EOF
