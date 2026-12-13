#pragma once

#include <ESPAsyncWebServer.h>

/** Starts the web server and mDNS. The web server always starts; returns whether mDNS did. */
bool startNormalMode(AsyncWebServer& server);

/** (Re)starts mDNS advertising of this device. Returns false if it could not start. */
bool startMdns();
void stopNormalMode(AsyncWebServer& server);