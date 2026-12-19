#!/bin/sh
# Tests write-telemetry-config.sh inside the gateway image, where /etc/nginx holds the real config:
#   docker run --rm --entrypoint /bin/sh -v "$PWD/gateway/scripts:/scripts:ro" <image> \
#     /scripts/test-write-telemetry-config.sh

set -u

SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
WRITE="$SCRIPT_DIR/write-telemetry-config.sh"
OTEL_DIR=/etc/nginx/otel
CLIENT_CONFIG=/usr/share/nginx/html/telemetry-config.js
FAILURES=0

fail() {
    printf 'FAIL: %s\n' "$1"
    FAILURES=$((FAILURES + 1))
}

pass() {
    printf 'ok: %s\n' "$1"
}

assert_empty() {
    for file in main.conf http.conf server.conf api.conf; do
        [ -f "$OTEL_DIR/$file" ] && [ ! -s "$OTEL_DIR/$file" ] || { fail "$1: $file is not empty"; return; }
    done
    pass "$1"
}

assert_contains() {
    grep -Fq -- "$3" "$OTEL_DIR/$2" && pass "$1" || fail "$1: $2 lacks '$3'"
}

assert_client_config() {
    grep -Fqx -- "window.sprootTelemetry = $2;" "$CLIENT_CONFIG" && pass "$1" \
        || fail "$1: telemetry-config.js is '$(cat "$CLIENT_CONFIG")'"
}

assert_lacks() {
    grep -Fq -- "$3" "$OTEL_DIR/$2" && fail "$1: $2 has '$3'" || pass "$1"
}

# Runs the script with only the given variables set.
write_with() {
    env -i PATH="$PATH" "$@" "$WRITE" "$OTEL_DIR" "$(dirname "$CLIENT_CONFIG")"
}

assert_nginx_accepts() {
    nginx -t -q 2>/tmp/nginx-test.log && pass "$1" || { fail "$1: $(cat /tmp/nginx-test.log)"; }
}

mkdir -p /etc/nginx/certs
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 1 \
    -subj /CN=test -keyout /etc/nginx/certs/active.key -out /etc/nginx/certs/active.crt \
    >/dev/null 2>&1

write_with
assert_empty "writes empty includes without an endpoint"
assert_client_config "tells the client tracing is off" '{ "enabled": false }'
[ "$(stat -c %a "$CLIENT_CONFIG")" = 644 ] && pass "lets nginx workers read the client config" \
    || fail "client config mode is $(stat -c %a "$CLIENT_CONFIG")"
assert_nginx_accepts "nginx accepts the config with telemetry off"

write_with OTEL_EXPORTER_OTLP_ENDPOINT="  "
assert_empty "treats a blank endpoint as off"

write_with OTEL_EXPORTER_OTLP_ENDPOINT=http://collector:4318 OTEL_SDK_DISABLED=TRUE
assert_empty "is off when OTEL_SDK_DISABLED is true"

write_with OTEL_EXPORTER_OTLP_ENDPOINT=http://collector.local:4318/ NODE_ENV=production SPROOT_VERSION=0.5.0
assert_contains "loads the module" main.conf "load_module modules/ngx_otel_module.so;"
assert_contains "exports over gRPC to the endpoint's host" http.conf 'endpoint "collector.local:4317";'
assert_contains "names the gateway service" http.conf 'otel_service_name "sproot-gateway";'
assert_contains "sets the environment from NODE_ENV" http.conf \
    'otel_resource_attr deployment.environment.name "production";'
assert_contains "sets the version from SPROOT_VERSION" http.conf 'otel_resource_attr service.version "0.5.0";'
assert_contains "skips the log stream" http.conf '~^/api/v2/system/logs/stream/?$ off;'
assert_contains "skips the camera streams" http.conf '~^/api/v2/camera/[^/]+/stream/?$ off;'
assert_contains "traces API requests" api.conf 'otel_trace $sproot_otel_trace;'
assert_contains "passes trace context upstream" api.conf 'otel_trace_context propagate;'
assert_contains "forwards browser spans to the collector over HTTP" server.conf \
    'set $sproot_otlp_traces_url "http://collector.local:4318/v1/traces";'
assert_contains "accepts only POST on the span proxy" server.conf 'limit_except POST'
assert_contains "limits span request bodies" server.conf 'client_max_body_size 1m;'
assert_contains "keeps span request bodies in memory" server.conf 'client_body_buffer_size 1m;'
assert_contains "resolves the collector at request time" server.conf 'resolver '
assert_client_config "tells the client tracing is on, with the environment" \
    '{ "enabled": true, "environment": "production" }'
assert_nginx_accepts "nginx accepts the config with telemetry on"

write_with OTEL_EXPORTER_OTLP_ENDPOINT=https://collector:4318/otlp
assert_contains "keeps https for a TLS endpoint" http.conf 'endpoint "https://collector:4317";'
assert_lacks "leaves out the environment without NODE_ENV" http.conf deployment.environment.name
assert_lacks "leaves out the version without SPROOT_VERSION" http.conf service.version
assert_contains "keeps the endpoint's path for browser spans" server.conf \
    '"https://collector:4318/otlp/v1/traces";'
assert_client_config "tells the client tracing is on without an environment" '{ "enabled": true }'

write_with OTEL_EXPORTER_OTLP_ENDPOINT=http://collector NGINX_OTEL_EXPORTER_ENDPOINT=otel-grpc:14317 \
    OTEL_SERVICE_NAME=greenhouse-gateway
assert_contains "uses NGINX_OTEL_EXPORTER_ENDPOINT when set" http.conf 'endpoint "otel-grpc:14317";'
assert_contains "takes the service name from OTEL_SERVICE_NAME" http.conf \
    'otel_service_name "greenhouse-gateway";'

if write_with OTEL_EXPORTER_OTLP_ENDPOINT=http://collector:4318 'OTEL_SERVICE_NAME=a"; evil' 2>/dev/null; then
    fail "rejects a value that would break out of its quotes"
else
    pass "rejects a value that would break out of its quotes"
fi

write_with OTEL_EXPORTER_OTLP_ENDPOINT=http://collector:4318
write_with
assert_empty "empties the includes when telemetry is turned off again"

if [ "$FAILURES" -gt 0 ]; then
    printf '%s failed\n' "$FAILURES"
    exit 1
fi
printf 'all passed\n'
