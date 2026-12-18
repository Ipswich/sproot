#!/bin/sh
# Writes the nginx OpenTelemetry includes into the directory given as $1 (default
# /etc/nginx/otel), and the client's telemetry-config.js into $2 (default /usr/share/nginx/html).
# The includes are empty unless OTEL_EXPORTER_OTLP_ENDPOINT is set, so nginx neither loads the
# module nor traces anything, and the client is told tracing is off.
#
#   main.conf    loads the module (main context)
#   http.conf    exporter, service name and resource attributes (http context)
#   server.conf  forwards the browser's spans from /otlp/v1/traces to the collector (server context)
#   api.conf     traces the request and passes traceparent upstream (/api locations)
#
# The module exports OTLP over gRPC, so its endpoint is NGINX_OTEL_EXPORTER_ENDPOINT, or else the
# host of OTEL_EXPORTER_OTLP_ENDPOINT on the OTLP gRPC port, 4317.

set -eu

OTEL_CONFIG_DIR=${1:-/etc/nginx/otel}
HTML_DIR=${2:-/usr/share/nginx/html}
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

# The collector's OTLP/HTTP traces URL, for the browser's spans.
http_traces_url() {
    printf '%s/v1/traces' "$(trim "$OTEL_EXPORTER_OTLP_ENDPOINT" | sed 's#/*$##')"
}

# A resolver for proxy_pass to a host name, which nginx would otherwise resolve once at startup and
# refuse to start without.
first_nameserver() {
    server=$(awk '$1 == "nameserver" { print $2; exit }' /etc/resolv.conf 2>/dev/null || true)
    case "$server" in
        *:*) printf '[%s]' "$server" ;;
        *) printf '%s' "$server" ;;
    esac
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

write_client_config() {
    printf 'window.sprootTelemetry = %s;\n' "$1" >"$HTML_DIR/telemetry-config.js"
    chmod 644 "$HTML_DIR/telemetry-config.js"
}

mkdir -p "$OTEL_CONFIG_DIR"
: >"$OTEL_CONFIG_DIR/main.conf"
: >"$OTEL_CONFIG_DIR/http.conf"
: >"$OTEL_CONFIG_DIR/server.conf"
: >"$OTEL_CONFIG_DIR/api.conf"

if ! is_telemetry_enabled; then
    write_client_config '{ "enabled": false }'
    exit 0
fi

service_name=$(trim "${OTEL_SERVICE_NAME:-}")
service_name=${service_name:-$DEFAULT_SERVICE_NAME}
environment_name=$(trim "${NODE_ENV:-}")
version=$(trim "${SPROOT_VERSION:-}")
endpoint=$(grpc_endpoint)
traces_url=$(http_traces_url)
nameserver=$(first_nameserver)
require_safe "$service_name"
require_safe "$environment_name"
require_safe "$version"
require_safe "$endpoint"
require_safe "$traces_url"
require_safe "$nameserver"

printf 'load_module modules/ngx_otel_module.so;\n' >"$OTEL_CONFIG_DIR/main.conf"

{
    printf 'otel_exporter {\n    endpoint "%s";\n}\n' "$endpoint"
    printf 'otel_service_name "%s";\n' "$service_name"
    if [ -n "$environment_name" ]; then
        printf 'otel_resource_attr deployment.environment.name "%s";\n' "$environment_name"
    fi
    if [ -n "$version" ]; then
        printf 'otel_resource_attr service.version "%s";\n' "$version"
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

{
    printf 'location = /otlp/v1/traces {\n'
    printf '    limit_except POST {\n        deny all;\n    }\n'
    printf '    client_max_body_size 1m;\n'
    printf '    client_body_buffer_size 1m;\n'
    if [ -n "$nameserver" ]; then
        printf '    resolver %s valid=60s;\n' "$nameserver"
    fi
    printf '    set $sproot_otlp_traces_url "%s";\n' "$traces_url"
    printf '    proxy_pass $sproot_otlp_traces_url;\n'
    printf '}\n'
} >"$OTEL_CONFIG_DIR/server.conf"

if [ -n "$environment_name" ]; then
    write_client_config "{ \"enabled\": true, \"environment\": \"$environment_name\" }"
else
    write_client_config '{ "enabled": true }'
fi

cat >"$OTEL_CONFIG_DIR/api.conf" <<'EOF'
otel_trace $sproot_otel_trace;
otel_trace_context propagate;
otel_span_name "$request_method /api";
otel_span_attr http.route /api;
otel_span_attr tls.protocol.version $ssl_protocol;
otel_span_attr sproot.gateway.upstream_response_time $upstream_response_time;
EOF
