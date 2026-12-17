#include <DNSServer.h>
#include <ESPAsyncWebServer.h>
#include <WiFi.h>

#include <WifiController.h>

#include "servers/Normal.h"
#include "servers/SoftAP.h"
#include "device/DeviceSettings.h"
#include "outputs/OutputSafety.h"
#include "serial/SerialCommands.h"
#include "servers/DeviceSocket.h"
#include "wifi/WifiState.h"

AsyncWebServer server(80);
DNSServer dnsServer;

WifiController wifiController;

String savedSSID;
String savedPASS;

void loadCredentials() {
  savedSSID = DeviceSettings::wifiSsid();
  savedPASS = DeviceSettings::wifiPassword();
}

// Modem sleep adds about 100 ms to each request on an idle link, and the devices are mains powered.
bool enterNormalMode() {
  WiFi.setSleep(false);
  return startNormalMode(server);
}

void switchToNormalMode() {
  stopSoftAPMode(server, dnsServer);
  WiFi.softAPdisconnect(true);
  wifiController.mdnsResult(millis(), enterNormalMode());
}

void switchToCaptivePortal() {
  stopNormalMode(server);
  startSoftAPMode(server, dnsServer);
}

void beginConnectAttempt() {
  loadCredentials();
  Serial.printf("Attempting to connect to %s...\n", savedSSID.c_str());
  WiFi.mode(WIFI_AP_STA); // keep the AP up while attempting STA connection
  WiFi.begin(savedSSID.c_str(), savedPASS.c_str());
}

void setup()
{
  Serial.begin(115200);
  DeviceSettings::load();
  OutputSafety::begin();
  loadCredentials();
  bool hasCredentials = savedSSID.length() > 0;

  if (hasCredentials) {
    WiFi.mode(WIFI_STA);
    WiFi.begin(savedSSID.c_str(), savedPASS.c_str());
    if (WiFi.waitForConnectResult() == WL_CONNECTED) {
      bool mdnsRunning = enterNormalMode();
      wifiController.start(ServerMode::Normal, hasCredentials);
      wifiController.mdnsResult(millis(), mdnsRunning);
      return;
    }
  }

  startSoftAPMode(server, dnsServer);
  wifiController.start(ServerMode::SoftAP, hasCredentials);
}

void loop() {
  handleSerialCommands();
  if (wifiController.mode() == ServerMode::SoftAP) {
    dnsServer.processNextRequest();
  } else {
    DeviceSocket::tick();
  }
  OutputSafety::tick();

  WifiConnectState stateBefore = wifiController.state();
  WifiAction action = wifiController.tick(millis(), WiFi.status() == WL_CONNECTED);
  WifiConnectState stateAfter = wifiController.state();

  if (stateBefore == WifiConnectState::Connecting && stateAfter == WifiConnectState::ConnectedGrace) {
    Serial.println("Connected! Switching to normal mode shortly.");
  } else if (stateBefore == WifiConnectState::Connecting && stateAfter == WifiConnectState::Failed) {
    Serial.println("Connection attempt timed out. Will retry on the next check interval.");
  }

  switch (action) {
    case WifiAction::BeginConnect:
      beginConnectAttempt();
      break;
    case WifiAction::SwitchToNormal:
      switchToNormalMode();
      break;
    case WifiAction::SwitchToSoftAP:
      Serial.println("Wi-Fi connection lost, switching to captive portal mode.\n");
      switchToCaptivePortal();
      break;
    case WifiAction::StartMdns:
      wifiController.mdnsResult(millis(), startMdns());
      break;
    case WifiAction::None:
      break;
  }
}
