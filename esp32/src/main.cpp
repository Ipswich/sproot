#include <DNSServer.h>
#include <ESPAsyncWebServer.h>
#include <Preferences.h>
#include <WiFi.h>

#include <WifiController.h>

#include "servers/Normal.h"
#include "servers/SoftAP.h"
#include "wifi/WifiState.h"

AsyncWebServer server(80);
Preferences prefs;
DNSServer dnsServer;

WifiController wifiController;

String savedSSID;
String savedPASS;

void loadCredentials() {
  prefs.begin("wifi", true);
  savedSSID = prefs.getString("ssid", "");
  savedPASS = prefs.getString("pass", "");
  prefs.end();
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
  if (wifiController.mode() == ServerMode::SoftAP) {
    dnsServer.processNextRequest();
  }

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
