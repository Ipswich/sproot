#include "Normal.h"
#include <ESPAsyncWebServer.h>
#include <ESPmDNS.h>
#include <WiFi.h>

#include "servers/DeviceSocket.h"
#include "utils/DeviceIdentity.h"

bool startMdns()
{
  MDNS.end();
  String hostname = getDeviceHostname();
  if (!MDNS.begin(hostname.c_str()) || !MDNS.addService("sproot-device", "tcp", 80)) {
    Serial.println("Error starting mDNS; will retry");
    MDNS.end();
    return false;
  }
  return true;
}

bool startNormalMode(AsyncWebServer& server)
{
  Serial.println("Starting Normal Mode...");

  // AsyncWebServer::on() and addHandler() append to a handler list that end() never clears, so each mode start
  // resets it first. reset() also deletes the previous WebSocket handler.
  DeviceSocket::stop();
  server.reset();
  DeviceSocket::begin(server);
  server.begin();

  return startMdns();
}

void stopNormalMode(AsyncWebServer& server) {
  DeviceSocket::stop();
  MDNS.end();
  server.end();
}
