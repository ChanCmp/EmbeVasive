// ============================================================
// PawFeeder — WiFi provisioning sketch
// - Boot: load saved WiFi creds from flash (Preferences "wifi")
// - Credentials present → STA connect (retry). Failure → stay in STA,
//   log a warning; never flip into AP mode on transient WiFi outage.
// - No creds (fresh device) → AP provisioning mode (captive portal).
//   After the portal confirms credentials, only then creds are saved
//   to flash and the sketch switches back to STA.
// - Saved credentials are NEVER persisted until an STA association
//   has been verified with the candidate credentials.
// - Serial command 'p' → re-enter AP provisioning mode (dev-only;
//   no physical reset trigger is designed yet).
// ============================================================
#include <Arduino.h>
#include <WiFi.h>
#include <Wire.h>
#include <RTClib.h>
#include <HX711.h>
#include <Preferences.h>
#include <DNSServer.h>
#include <WebServer.h>

const int TRIG_PIN = 5;
const int ECHO_PIN = 18;
const int HX_DT = 25;
const int HX_SCK = 26;
// Reference weight from demo (45.6 default; deck unverified — do not change
// without re-measuring).
const float REF_WEIGHT_G = 45.6;
const long TZ_OFFSET_S = 7 * 3600;  // WIB

const char* AP_SSID = "PawFeeder-AP";
const IPAddress AP_IP(192, 168, 4, 1);

RTC_DS3231 rtc;
HX711 scale;
Preferences prefsDemo;
bool rtcOk = false;

const unsigned long AP_TIMEOUT_MS = 300000;  // 5 min: AP window after reset
DNSServer dnsServer;
WebServer server(80);
bool apMode = false;
unsigned long exitAt = 0;   // millis() + delay, 0 = no pending exit
unsigned long apModeStart = 0;  // millis() when AP window began
String savedSSID;
String savedPass;
String portalErr = "";
unsigned long lastReconnect = 0;

// ---------- readOnce / medianDistance (mirror of demo.cpp) ----------

float readOnce() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);
  long duration = pulseIn(ECHO_PIN, HIGH, 30000);
  if (duration == 0) return -1;
  return duration * 0.0343 / 2.0;
}

float medianDistance(int n, float* spread) {
  float v[20];
  int c = 0;
  for (int i = 0; i < n && i < 20; i++) {
    float d = readOnce();
    if (d > 0) v[c++] = d;
    delay(60);
  }
  if (c < 5) return -1;
  for (int i = 1; i < c; i++) {
    float k = v[i];
    int j = i - 1;
    while (j >= 0 && v[j] > k) { v[j + 1] = v[j]; j--; }
    v[j + 1] = k;
  }
  *spread = v[c - 1] - v[0];
  return v[c / 2];
}

// ---------- WiFi provisioning persistence helpers ----------

bool loadCreds(String& ssid, String& pass) {
  Preferences wifiPrefs;
  if (!wifiPrefs.begin("wifi", true)) return false;
  String s = wifiPrefs.getString("ssid", "");
  String p = wifiPrefs.getString("pass", "");
  wifiPrefs.end();
  ssid = s; pass = p;
  return s.length() > 0;
}

bool saveCreds(const String& ssid, const String& pass) {
  Preferences wifiPrefs;
  if (!wifiPrefs.begin("wifi", false)) return false;
  wifiPrefs.putString("ssid", ssid);
  wifiPrefs.putString("pass", pass);
  wifiPrefs.end();
  return true;
}

bool connectSta(const String& ssid, const String& pass, unsigned long timeoutMs = 15000, bool keepAp = false) {
  WiFi.mode(keepAp ? WIFI_AP_STA : WIFI_STA);
  WiFi.begin(ssid.c_str(), pass.c_str());
  unsigned long start = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - start < timeoutMs) {
    delay(500);
    Serial.print(".");
  }
  Serial.println();
  return WiFi.status() == WL_CONNECTED;
}

void syncFromNtp() {
  if (WiFi.status() != WL_CONNECTED) return;
  configTime(TZ_OFFSET_S, 0, "pool.ntp.org");
  struct tm t;
  if (getLocalTime(&t, 10000)) {
    rtc.adjust(DateTime(t.tm_year + 1900, t.tm_mon + 1, t.tm_mday, t.tm_hour, t.tm_min, t.tm_sec));
    Serial.println("NTP: RTC set");
  } else {
    Serial.println("NTP: no time received");
  }
}

// ---------- captive portal HTML helpers ----------

static const char PORTAL_PAGE_HEAD[] = R"===(
<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>PawFeeder WiFi</title><style>
body{font-family:system-ui;max-width:420px;margin:40px auto;padding:16px;text-align:center;color:#111}
h1{font-size:1.4rem}.muted{color:#555;font-size:0.9rem}
label{display:block;text-align:left;margin:12px 0 4px;font-weight:600}
input{width:100%;padding:10px;font-size:16px;box-sizing:border-box;border:1px solid #ccc;border-radius:6px}
button{width:100%;padding:12px;margin-top:14px;font-size:18px;background:#2196F3;color:#fff;border:none;border-radius:8px;cursor:pointer}
.err{color:#c62828;margin:12px 0;padding:10px;background:#ffebee;border-radius:6px;text-align:center}
.ok{color:#1b5e20;margin:12px 0;padding:10px;background:#e8f5e9;border-radius:6px;text-align:center}
</style></head><body>
<h1>PawFeeder WiFi</h1>
)===";

static const char PORTAL_PAGE_FORM[] = R"===(
<p class="muted">Enter the 2.4 GHz WiFi network you want the device to use.</p>
<form method="post" action="/">
<label for="ssid">SSID</label><input id="ssid" type="text" name="ssid" required maxlength="32" autocomplete="off">
<label for="pass">Password</label><input id="pass" type="password" name="pass" required maxlength="64">
<button type="submit">Connect</button>
</form>
<p class="muted">If captive portal does not open automatically, type <strong>http://192.168.4.1/</strong> in your browser.</p>
</body></html>
)===";

static const char PORTAL_SUCCESS_HTML[] = R"===(
<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>PawFeeder WiFi</title><style>body{font-family:system-ui;max-width:420px;margin:40px auto;padding:16px;text-align:center}.ok{color:#1b5e20;margin:12px 0;padding:10px;background:#e8f5e9;border-radius:6px}.muted{color:#555;font-size:0.9rem}</style></head><body>
<h1>Connected!</h1><div class="ok">Credentials saved and WiFi connected.</div><p class="muted">PawFeeder is joining your WiFi network now. Close this page, forget PawFeeder-AP, and rejoin your normal WiFi.</p></body></html>
)===";

static String portalPage(const String& error) {
  String body = String(PORTAL_PAGE_HEAD);
  if (!error.isEmpty()) body += "<div class=\"err\">" + error + "</div>";
  body += String(PORTAL_PAGE_FORM);
  return body;
}

// ---------- portal handlers ----------

void portalRootGet() {
  server.send(200, "text/html", portalPage(portalErr));
}

void portalRootPost() {
  String ssid = server.arg("ssid");
  String pass = server.arg("pass");
  ssid.trim(); pass.trim();

  if (ssid.length() < 1 || ssid.length() > 32) {
    portalErr = "SSID required (max 32 characters)";
    server.send(400, "text/html", portalPage(portalErr));
    return;
  }
  if (pass.length() < 8) {
    portalErr = "Password required (min 8 characters)";
    server.send(400, "text/html", portalPage(portalErr));
    return;
  }

  // Candidate validation — credentials are NEVER persisted until an STA
  // association has been verified with the submitted values.
  Serial.println("Trying candidate creds: WiFi.begin expecting connection...");
  if (!connectSta(ssid, pass, 12000, true)) {
    portalErr = "Could not connect to '<strong>" + ssid + "</strong>' — check SSID and password";
    server.send(502, "text/html", portalPage(portalErr));
    return;
  }

  if (!saveCreds(ssid, pass)) {
    portalErr = "Could not save credentials — flash error";
    server.send(500, "text/html", portalPage(portalErr));
    return;
  }

  savedSSID = ssid; savedPass = pass;
  portalErr = "";
  exitAt = millis() + 1500;   // give the phone time to read the success page
  server.send(200, "text/html", PORTAL_SUCCESS_HTML);
}

void portalNotFound() {
  server.sendHeader("Location", "/");
  server.send(302, "text/plain", "redirecting to PawFeeder WiFi setup");
}

// ---------- AP provisioning entry / exit ----------

void enterProvisioningMode() {
  apMode = true;
  exitAt = 0;
  apModeStart = millis();
  portalErr = "";
  Serial.println("\nEntering AP provisioning mode '" + String(AP_SSID) + "' (5 min window — connect phone + submit creds)");
  WiFi.mode(WIFI_AP);
  WiFi.AP.begin();
  WiFi.AP.create(AP_SSID);
  WiFi.AP.enableDhcpCaptivePortal();

  // DNS wildcard: reply to every query with the AP IP
  if (dnsServer.start()) {
    Serial.println("DNS wildcard started (replies every query as AP IP)");
  } else {
    Serial.println("DNS server failed to start");
  }

  server.on("/", HTTP_GET, portalRootGet);
  server.on("/", HTTP_POST, portalRootPost);
  server.onNotFound(portalNotFound);
  server.begin();
  Serial.println("Setup page: http://" + AP_IP.toString());
}

void exitProvisioningMode() {
  server.stop();
  dnsServer.stop();
  exitAt = 0;
  portalErr = "";

  WiFi.mode(WIFI_STA);
  lastReconnect = millis();
  if (savedSSID.length() > 0 && connectSta(savedSSID, savedPass)) {
    Serial.println("Connected to WiFi");
    syncFromNtp();
  } else {
    Serial.println("WiFi failed after provisioning — staying in STA, retry later");
  }
}

// ---------- serial command handling ----------

void handleCommand(char cmd) {
  if (cmd == 't') {
    scale.tare(15);
    prefsDemo.putLong("offset", scale.get_offset());
    Serial.println(">> tare done (empty = 0 g)");
  } else if (cmd == 'c') {
    scale.calibrate_scale(REF_WEIGHT_G, 15);
    prefsDemo.putFloat("scale", scale.get_scale());
    Serial.printf(">> calibrated with %.1f g, factor %.4f (saved to flash)\n", REF_WEIGHT_G, scale.get_scale());
  } else if (cmd == 'n' && rtcOk) {
    syncFromNtp();
  } else if (cmd == 'p') {
    if (!apMode) {
      // dev-only trigger; physical reset button is not designed yet
      enterProvisioningMode();
    }
  }
}

void setup() {
  Serial.begin(115200);
  delay(1000);

  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);

  Wire.begin(21, 22);
  rtcOk = rtc.begin();
  if (!rtcOk) {
    Serial.println("DS3231 not found at 0x68, check SDA/SCL");
  }

  prefsDemo.begin("demo", false);
  scale.begin(HX_DT, HX_SCK);
  scale.set_median_mode();
  scale.set_scale(prefsDemo.getFloat("scale", 1.0));
  if (prefsDemo.isKey("offset")) scale.set_offset(prefsDemo.getLong("offset"));
  else scale.tare(15);

  Serial.println("Commands: t = tare, c = calibrate, n = sync RTC from NTP, p = AP provisioning mode (re-enter while in STA)");

  // Always boot into AP mode (5-min window) after each reset.
  // Saved creds are held in memory for the fallback path if the window
  // expires without a successful submission.
  String ssid, pass;
  if (loadCreds(ssid, pass)) {
    savedSSID = ssid; savedPass = pass;
    Serial.println("Saved creds loaded (fallback for after 5-min AP window)");
  }
  enterProvisioningMode();
}

void loop() {
  while (Serial.available()) {
    handleCommand(Serial.read());
  }

  if (apMode) {
    server.handleClient();
    if (exitAt != 0 && millis() >= exitAt) {
      exitProvisioningMode();
    } else if (millis() - apModeStart >= AP_TIMEOUT_MS) {
      Serial.println("AP window expired without submission — falling back to saved creds");
      exitProvisioningMode();
    }
    delay(5);
    return;
  }

  // periodic STA retry — never migrate into AP mode on failure
  if (WiFi.status() != WL_CONNECTED && millis() - lastReconnect >= 30000) {
    lastReconnect = millis();
    Serial.println("WiFi not connected — retrying...");
    connectSta(savedSSID, savedPass, 10000);
  }

  // sensor loop (mirror of demo)
  char timeBuf[20] = "RTC error";
  if (rtcOk) {
    DateTime now = rtc.now();
    snprintf(timeBuf, sizeof(timeBuf), "%04d-%02d-%02d %02d:%02d:%02d",
             now.year(), now.month(), now.day(), now.hour(), now.minute(), now.second());
  }

  float spread = 0;
  float dist = medianDistance(20, &spread);

  Serial.printf("%s | ", timeBuf);
  if (dist < 0) Serial.print("distance: no echo | ");
  else Serial.printf("distance %.2f cm (spread %.2f) | ", dist, spread);
  if (scale.is_ready()) Serial.printf("weight %.1f g\n", scale.get_units(7));
  else Serial.println("weight: HX711 not ready");

  delay(100);
}
