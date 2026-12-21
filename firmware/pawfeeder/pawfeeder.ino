/* PawFeeder — Unified Production Firmware
   Captive portal + Reverse-Claim + NVS + BOOT reset + LED status + heartbeat.

   Repo convention: firmware/demo/demo.cpp is UNTOUCHED. This sketch supersedes
   provision.cpp / net_test.cpp for production. demo.cpp remains as a reference.

  Honest scope:
   - WiFi provisioning wizard (AP mode + captive portal)
   - Reverse-claim via backend API (api_key delivered by backend over HTTPS POST)
   - Heartbeat upload to backend (/api/device/readings)
   - Feeding cycle: schedule cache + servo dropper + POST/PATCH feedings
   - Telemetry: bowl weight (HX711) + hopper pct (HC-SR04) in heartbeat
   - TLS verification uses ESP32 Core's built-in Mozilla CA bundle
     (NetworkClientSecure.useBuiltinCACertBundle) for HTTPS; plain HTTP is
     still permitted for local LAN demos.
*/

#include <Arduino.h>
#include <esp_mac.h>
#include <esp_task_wdt.h>
#include <WiFi.h>
#include <WiFiClient.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <WebServer.h>
#include <DNSServer.h>
#include <Preferences.h>
#include <RTClib.h>
#include <HX711.h>
#include <ArduinoJson.h>
#include <ESP32Servo.h>

// ------------------------------------------------ pinout
#define BOOT_BTN_PIN   0    // ESP32 DevKit GPIO 0 — hold >= 5000ms for pairing/factory reset
#define STATUS_LED_PIN 2    // ESP32 DevKit onboard LED
#define TRIG_PIN       5    // HC-SR04 trigger
#define ECHO_PIN       18   // HC-SR04 echo (via 1k/2k divider)
#define HX_DT          25   // HX711 data
#define HX_SCK         26   // HX711 clock
#define SDA_PIN        21   // DS3231 SDA
#define SCL_PIN        22   // DS3231 SCL
#define SERVO_PIN      13   // MG996R dropper servo

// ------------------------------------------------ constants
#define AP_TIMEOUT_EXIT_MS 1500        // success page display window
#define CONNECT_TIMEOUT_MS 15000
#define HEARTBEAT_MS      30000
#define RECONNECT_MS      30000
#define NTP_OFFSET_S      (7 * 3600)   // WIB (UTC+7, no DST)
#define REF_WEIGHT_G      25.1         // beban kalibrasi fisik (gram)
#define DEFAULT_API_BASE_URL "https://pawfeeder-ten.vercel.app"  // production default; override via portal api_url
#define SERVO_OPEN_MS           1200          // fallback open duration when HX711 unready
#define SERVO_OPEN_ANGLE        80            // dropper open angle (deg); 0 = closed (45/65 deg bridged in bench)
#define TARGET_FEED_G           15.0f         // target portion per feed (g)
#define DISPENSE_EARLY_CUTOFF_G 1.5f          // in-flight overshoot compensation (g) [hypothesis]
#define SERVO_MAX_OPEN_MS       6000          // safety cap if hopper empty/jammed
#define POST_CLOSE_SETTLE_MS    1000          // settle delay after close before reading after_g
#define LEFTOVER_WAIT_MS        (30 * 60000UL) // pet feeding window before leftover PATCH
#define MAX_SCHEDS              8
#define SCHED_BLOB_VER          1
#define HOPPER_FULL_CM          5.0f
#define HOPPER_EMPTY_CM         18.2f
#define HOPPER_SAMPLES          20
#define HOPPER_SAMPLE_GAP_MS    65            // >60 ms inter-ping guard
#define OFFLINE_QUEUE_SIZE      16            // RAM FIFO slots (volatile on power loss)
#define OFFLINE_RETRY_MS        30000UL

// ------------------------------------------------ globals
RTC_DS3231 rtc;
HX711 scale;
Preferences prefs;
WebServer server(80);
DNSServer dnsServer;
WiFiClientSecure secure;
HTTPClient http;

bool rtcOk = false;
bool apMode = false;
bool ntpSynced = false;
unsigned long lastNtpAttempt = 0;
String savedSSID;
String savedPass;
String savedApiKey;
String savedApiUrl;
int32_t savedDeviceId = -1;

unsigned long exitAt = 0;           // exit-AP timer (success path)
unsigned long bootHoldStart = 0;
bool bootResetTriggered = false;
unsigned long lastHeartbeat = 0;
unsigned long lastReconnect = 0;
bool ledOn = false;
unsigned long lastLedToggle = 0;
int consecutiveUnauthorized = 0;
Servo feederServo;
struct SchedSlot { int32_t id; int minute; };
struct SchedBlob { uint8_t ver; uint8_t count; SchedSlot slots[MAX_SCHEDS]; };
static_assert(sizeof(SchedBlob) == 68, "SchedBlob layout mismatch");
SchedSlot scheds[MAX_SCHEDS];
int nScheds = 0;
int lastSchedMinute = -1;      // minute-of-day (0..1439) of last schedule fetch attempt
int32_t dispensedIds[MAX_SCHEDS];  // id jadwal yang sudah di-fire hari itu (sentinel -1)
int dispensedDay = -1;
struct PendingFeed { int32_t id; unsigned long at; unsigned long nextTry; float before; float dispensed; };
PendingFeed pending[MAX_SCHEDS];   // id == -1 = slot bebas
struct OfflineFeed { int32_t schedId; uint32_t wibEpoch; float dispensedG; }; // wibEpoch = t.unixtime() (WIB)
OfflineFeed offQueue[OFFLINE_QUEUE_SIZE];
uint8_t offHead = 0, offCount = 0;
unsigned long offNextTry = 0;
bool rtcTimeValid = false;         // RTC present && !lostPower, atau sudah di-set dari NTP

enum LedMode { LED_AP, LED_CONNECT, LED_ONLINE, LED_OFFLINE };

// ------------------------------------------------ config I/O
bool loadConfig() {
  prefs.begin("pawfeeder", true);   // read-only
  savedSSID        = prefs.getString("ssid", "");
  savedPass        = prefs.getString("pass", "");
  savedApiKey      = prefs.getString("api_key", "");
  savedApiUrl      = prefs.getString("api_url", DEFAULT_API_BASE_URL);
  savedDeviceId    = prefs.getInt("device_id", -1);
  prefs.end();

  prefs.begin("calib", true);
  scale.set_scale(prefs.getFloat("scale", 1.0));
  if (prefs.isKey("offset")) scale.set_offset(prefs.getLong("offset"));
  else if (scale.is_ready()) scale.tare(15);
  else Serial.println("HX711 not ready — skip initial tare");
  prefs.end();

  Serial.printf("loadConfig: ssid='%s' api_key_len=%d device_id=%d\n",
                savedSSID.c_str(), savedApiKey.length(), savedDeviceId);
  return savedSSID.length() > 0 && savedApiKey.length() > 0;
}

void saveConfig(const String& ssid, const String& pass, const String& apiKey,
                const String& apiUrl, int32_t deviceId) {
  secure.stop(); // host/api_url bisa berubah — jangan reuse TLS session lama
  prefs.begin("pawfeeder", false);
  prefs.putString("ssid", ssid);
  prefs.putString("pass", pass);
  prefs.putString("api_key", apiKey);
  prefs.putString("api_url", apiUrl);
  prefs.putInt("device_id", deviceId);
  prefs.end();

  savedSSID = ssid; savedPass = pass; savedApiKey = apiKey;
  savedApiUrl = apiUrl; savedDeviceId = deviceId;
  consecutiveUnauthorized = 0;
}

void clearPairingConfig() {
  prefs.begin("pawfeeder", false);
  prefs.clear();
  prefs.end();
  prefs.begin("scheds", false);
  prefs.clear();
  prefs.end();
  savedSSID = ""; savedPass = ""; savedApiKey = "";
  savedApiUrl = DEFAULT_API_BASE_URL; savedDeviceId = -1;
  consecutiveUnauthorized = 0;
  nScheds = 0; lastSchedMinute = -1;
  offHead = 0; offCount = 0; offNextTry = 0;
  secure.stop();
  WiFi.disconnect(true, true);
  ntpSynced = false;
  Serial.println("Config cleared (api_key, ssid, pass, device_id, scheds)");
}

// ------------------------------------------------ hardware
String getHardwareId() {
  // Factory WiFi STA MAC from eFuse — valid even before WiFi.mode() is set
  uint8_t mac[6] = {0};
  esp_read_mac(mac, ESP_MAC_WIFI_STA);
  char buf[18];
  snprintf(buf, sizeof(buf), "%02X:%02X:%02X:%02X:%02X:%02X",
           mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
  return String(buf);
}

String getApSsid() {
  String mac = getHardwareId(); // "B4:BF:E9:05:CC:F8" (len 17)
  String suffix = mac.length() >= 5 ? mac.substring(mac.length() - 5) : mac;
  suffix.replace(":", "");
  suffix.toUpperCase();
  return "PawFeeder-" + suffix;
}

// ------------------------------------------------ LED
void updateStatusLed() {
  LedMode mode;
  if (apMode) mode = LED_AP;
  else if (WiFi.status() == WL_CONNECTED && savedApiKey.length() > 0) mode = LED_ONLINE;
  else if (WiFi.status() == WL_CONNECTED) mode = LED_CONNECT;
  else mode = LED_OFFLINE;

  unsigned long interval = 150;
  if (mode == LED_AP) interval = 150;
  else if (mode == LED_CONNECT) interval = 400;
  else if (mode == LED_ONLINE) interval = 0;   // solid
  else interval = 1500;

  if (mode == LED_ONLINE) {
    if (!ledOn) { digitalWrite(STATUS_LED_PIN, HIGH); ledOn = true; }
    return;
  }
  if (millis() - lastLedToggle >= interval) {
    ledOn = !ledOn;
    digitalWrite(STATUS_LED_PIN, ledOn ? HIGH : LOW);
    lastLedToggle = millis();
  }
}

// ------------------------------------------------ WiFi
bool connectSta(const String& ssid, const String& pass, unsigned long timeoutMs, bool keepAp = false) {
  WiFi.mode(keepAp ? WIFI_AP_STA : WIFI_STA);
  WiFi.begin(ssid.c_str(), pass.c_str());
  unsigned long start = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - start < timeoutMs) {
    esp_task_wdt_reset();
    delay(500);
  }
  return WiFi.status() == WL_CONNECTED;
}

void syncFromNtp() {
  if (WiFi.status() != WL_CONNECTED) return;
  lastNtpAttempt = millis();
  Serial.println("NTP: connecting...");
  configTime(NTP_OFFSET_S, 0, "pool.ntp.org", "time.nist.gov");
  struct tm t;
  if (getLocalTime(&t, 5000)) {
    ntpSynced = true;
    if (rtcOk) {
      rtc.adjust(DateTime(t.tm_year + 1900, t.tm_mon + 1, t.tm_mday, t.tm_hour, t.tm_min, t.tm_sec));
      rtcTimeValid = true;
      Serial.println("NTP: RTC DS3231 set");
    } else {
      Serial.println("NTP: system time set (RTC absent)");
    }
  } else {
    Serial.println("NTP: failed (timeout)");
  }
}

// ------------------------------------------------ HTTP helper
// HTTPS menggunakan Mozilla Root CA bundle bawaan ESP32 Core (useBuiltinCACertBundle).
// Plain HTTP tetap didukung untuk server LAN lokal saat demo.
static int execHttp(HTTPClient& http, const String& method, const String& body,
                    const String& apiKey, String* outResponse) {
  if (apiKey.length() > 0) http.addHeader("X-Device-Key", apiKey);
  http.addHeader("Content-Type", "application/json");
  http.setTimeout(10000);
  int code = (strcmp(method.c_str(), "GET") == 0) ? http.GET() : http.sendRequest(method.c_str(), body);
  if (code > 0) {
    String resp = http.getString();
    if (outResponse) *outResponse = resp;
  } else if (outResponse) {
    *outResponse = "";
  }
  http.end();
  return code;
}

void httpRequest(const String& url, const String& method, const String& body,
                 int* outCode, String* outResponse, const String& apiKey) {
  int code = -1;
  if (url.startsWith("https://")) {
    if (http.begin(secure, url)) code = execHttp(http, method, body, apiKey, outResponse);
  } else {
    HTTPClient plainHttp;
    WiFiClient plain;
    if (plainHttp.begin(plain, url)) code = execHttp(plainHttp, method, body, apiKey, outResponse);
  }
  if (outCode) *outCode = code;
}

// ------------------------------------------------ claim to backend
bool claimToBackend(const String& apiUrl, const String& token, const String& hardwareId,
                   String& outApiKey, int32_t& outDeviceId, String& outError) {
  esp_task_wdt_reset();
  if (WiFi.status() != WL_CONNECTED) { outError = "Tidak terhubung ke WiFi"; return false; }

  String body = "{\"pairing_token\":\"" + token + "\",\"hardware_id\":\"" + hardwareId + "\"}";
  String url = apiUrl + "/api/device/pair";
  int code = 0; String response = "";
  httpRequest(url, "POST", body, &code, &response, "");

  if (code == 200) {
    JsonDocument doc;
    DeserializationError err = deserializeJson(doc, response);
    if (err) { outError = String("Respon server tidak valid: ") + err.c_str(); return false; }
    const char* key = doc["api_key"];
    if (key && key[0]) {
      outApiKey = key;
      outDeviceId = doc["device_id"].as<int32_t>();
      return true;
    }
    outError = "Respon server tidak menyertakan api_key";
    return false;
  }

  // Error path: surface backend message
  JsonDocument doc;
  deserializeJson(doc, response);
  const char* err = doc["error"];
  outError = (err && err[0]) ? String(err) : ("HTTP " + String(code));
  return false;
}

// ------------------------------------------------ AP provisioning
void enterProvisioningMode() {
  apMode = true;
  exitAt = 0;
  String apSsid = getApSsid();
  Serial.println("\nEntering AP provisioning mode '" + apSsid + "'");
  WiFi.mode(WIFI_AP_STA);
  WiFi.softAP(apSsid.c_str(), "pawfeeder-setup"); // pass AP; rotasi per deployment
  dnsServer.start(53, "*", WiFi.softAPIP());

  static bool registered = false;
  if (!registered) {
  server.on("/", HTTP_GET, []() {
    server.send(200, "text/html", portalHtml());
  });

  server.on("/scan", HTTP_GET, []() {
    int n = WiFi.scanNetworks();
    JsonDocument doc;
    JsonArray arr = doc.to<JsonArray>();
    for (int i = 0; i < n; i++) {
      String s = WiFi.SSID(i);
      if (s.length() == 0) continue;
      JsonObject obj = arr.add<JsonObject>();
      obj["ssid"] = s;
      obj["rssi"] = WiFi.RSSI(i);
    }
    WiFi.scanDelete(); // bebasin heap hasil scan
    String out;
    serializeJson(doc, out);
    server.send(200, "application/json", out);
  });

  server.on("/", HTTP_POST, []() {
    portalPairPost();
  });

  server.onNotFound([]() {
    server.sendHeader("Location", "http://192.168.4.1/");
    server.send(302, "text/html", "");
  });
    registered = true;
  }

  server.begin();
  Serial.println("Setup page: http://192.168.4.1/");
  updateStatusLed();
}

String htmlEscape(const String& s) {
  String out;
  out.reserve(s.length());
  for (size_t i = 0; i < s.length(); i++) {
    char c = s[i];
    if (c == '&') out += "&amp;";
    else if (c == '<') out += "&lt;";
    else if (c == '>') out += "&gt;";
    else if (c == '"') out += "&quot;";
    else if (c == '\'') out += "&#39;";
    else out += c;
  }
  return out;
}

String portalHtml() {
  String curUrl = htmlEscape(savedApiUrl.length() > 0 ? savedApiUrl : String(DEFAULT_API_BASE_URL));
  return "<!DOCTYPE html><html lang='id'><head><meta charset='utf-8'>"
         "<meta name='viewport' content='width=device-width, initial-scale=1'>"
         "<title>PawFeeder Setup</title>"
         "<style>body{font-family:system-ui;background:#f5f7fa;padding:24px;max-width:420px;margin:auto;color:#1a1a1a}"
         "h1{font-size:20px;margin:0 0 6px}label{display:block;font-weight:600;margin-top:12px;font-size:14px}"
         "input,select{width:100%;padding:10px;margin-top:4px;border:1px solid #d0d5dd;border-radius:6px;box-sizing:border-box;font-size:15px}"
         "button{width:100%;padding:12px;margin-top:16px;background:#0e7490;color:#fff;border:none;border-radius:8px;font-size:16px;font-weight:600;cursor:pointer}"
         ".note{color:#6b7280;font-size:13px;margin:6px 0 0}.hide{display:none}</style></head><body>"
         "<h1>PawFeeder Setup</h1>"
         "<p class='note'>Pilih WiFi rumah (2.4 GHz), masukkan password, dan kode pairing 6 digit dari dashboard.</p>"
         "<form method='POST' action='/'>"
         "<label for='ssid'>WiFi (2.4 GHz)</label>"
         "<select id='ssid' name='ssid' required>"
         "<option value=''>Memuat daftar…</option>"
         "</select>"
         "<input type='text' id='ssid_manual' name='ssid_manual' class='hide' placeholder='Ketik nama WiFi (SSID)' maxlength='32' autocomplete='off'>"
         "<label for='pass'>Password WiFi</label>"
         "<input type='password' id='pass' name='pass' maxlength='64'>"
         "<label for='token'>Kode pairing (6 digit)</label>"
         "<input type='text' id='token' name='token' inputmode='numeric' maxlength='10' pattern='[0-9\\s-]{6,10}' placeholder='mis. 482 910' autocomplete='off' required>"
         "<label for='api_url'>URL Server Dashboard</label>"
         "<input type='url' id='api_url' name='api_url' value='" + curUrl + "' placeholder='http://192.168.x.x:3000' required>"
         "<button type='submit'>Hubungkan</button>"
         "</form>"
         "<p class='note'>Ganti URL Server sesuai IP LAN laptop demo atau URL HTTPS dashboard.</p>"
         "<script>"
         "const s=document.getElementById('ssid'),m=document.getElementById('ssid_manual');"
         "s.addEventListener('change',()=>{const man=s.value==='__manual__';m.classList.toggle('hide',!man);m.required=man;});"
         "fetch('/scan').then(r=>r.json()).then(list=>{s.innerHTML='';"
         "if(list&&list.length){list.forEach(n=>{const o=document.createElement('option');o.value=n.ssid;o.textContent=n.ssid+' ('+n.rssi+' dBm)';s.appendChild(o);});}"
         "const mo=document.createElement('option');mo.value='__manual__';mo.textContent='Ketik SSID manual…';s.appendChild(mo);"
         "if(!list||!list.length){s.value='__manual__';m.classList.remove('hide');m.required=true;}"
         "}).catch(()=>{s.innerHTML='<option value=\"__manual__\">Ketik SSID manual…</option>';m.classList.remove('hide');m.required=true;});"
         "</script>"
         "</body></html>";
}

String successHtml(const String& name) {
  return "<!DOCTYPE html><html lang='id'><head><meta charset='utf-8'>"
         "<title>PawFeeder Terhubung</title>"
         "<style>body{font-family:system-ui;background:#f5f7fa;padding:24px;max-width:420px;margin:auto;color:#1a1a1a;text-align:center;padding-top:48px}"
         "h1{color:#15803d;font-size:24px}</style></head><body>"
         "<h1>Berhasil Terhubung!</h1>"
         "<p>Perangkat '" + htmlEscape(name) + "' terhubung. Kamu boleh menutup halaman ini — portal otomatis berakhir.</p>"
         "</body></html>";
}

String errorHtml(const String& msg) {
  return "<!DOCTYPE html><html lang='id'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width, initial-scale=1'>"
         "<title>PawFeeder — Error</title>"
         "<style>body{font-family:system-ui;background:#f5f7fa;padding:24px;max-width:420px;margin:auto;color:#1a1a1a}"
         "h1{color:#b91c1c;font-size:20px}</style></head><body>"
         "<h1>Gagal</h1><p>" + htmlEscape(msg) + "</p>"
         "<a href='/' style='color:#2563eb'>Coba lagi</a>"
         "</body></html>";
}

bool isRfc1918HttpUrl(const String& url) {
  if (!url.startsWith("http://")) return false;
  int end = url.indexOf('/', 7);
  int colon = url.indexOf(':', 7);
  if (colon > 0 && (end < 0 || colon < end)) end = colon;
  String host = (end > 7) ? url.substring(7, end) : url.substring(7);
  int a, b, c, d, n = 0;
  if (sscanf(host.c_str(), "%d.%d.%d.%d%n", &a, &b, &c, &d, &n) != 4 || n != (int)host.length()) return false;
  if (a < 0 || a > 255 || b < 0 || b > 255 || c < 0 || c > 255 || d < 0 || d > 255) return false;
  return a == 10 || (a == 192 && b == 168) || (a == 172 && b >= 16 && b <= 31);
}
void portalPairPost() {
  String ssid = server.arg("ssid");
  if (ssid == "__manual__") ssid = server.arg("ssid_manual");
  ssid.trim();
  String pass = server.arg("pass");
  String token = server.arg("token");

  // Validate SSID & Password
  if (ssid.length() < 1 || ssid.length() > 32) {
    server.send(400, "text/html", errorHtml("SSID tidak valid (1–32 karakter)"));
    return;
  }
  if (pass.length() > 64) {
    server.send(400, "text/html", errorHtml("Password terlalu panjang (maks 64 karakter)"));
    return;
  }

  // Strip spasi & tanda hubung agar "482 910" / "482-910" diterima
  String cleanToken = token;
  cleanToken.trim();
  cleanToken.replace(" ", "");
  cleanToken.replace("-", "");
  bool tokenOk = (cleanToken.length() == 6);
  for (size_t i = 0; i < cleanToken.length() && tokenOk; i++) {
    if (!isDigit(cleanToken.charAt(i))) tokenOk = false;
  }
  if (!tokenOk) {
    server.send(400, "text/html", errorHtml("Kode pairing harus 6 digit angka"));
    return;
  }

  // Validate & normalize API URL
  String apiUrl = server.arg("api_url");
  apiUrl.trim();
  if (apiUrl.length() == 0) apiUrl = savedApiUrl.length() > 0 ? savedApiUrl : String(DEFAULT_API_BASE_URL);
  while (apiUrl.endsWith("/")) apiUrl.remove(apiUrl.length() - 1);
  if (!apiUrl.startsWith("http://") && !apiUrl.startsWith("https://")) {
    server.send(400, "text/html", errorHtml("URL Server harus diawali http:// atau https://"));
    return;
  }
  if (apiUrl.startsWith("http://") && !isRfc1918HttpUrl(apiUrl)) {
    server.send(400, "text/html", errorHtml("HTTP polos hanya diizinkan untuk IP LAN (10.x, 172.16-31.x, 192.168.x); gunakan https:// untuk server publik"));
    return;
  }

  // Step 3: validate WiFi with AP alive
  Serial.println("Validating WiFi (keep AP alive)...");
  if (!connectSta(ssid, pass, CONNECT_TIMEOUT_MS, true)) {
    WiFi.disconnect(false); // release percobaan STA; portal tetap hidup
    server.send(502, "text/html", errorHtml("Gagal konek ke WiFi rumah — cek password / SSID (pastikan 2.4 GHz)"));
    return;
  }
  Serial.printf("WiFi connected: IP %s\n", WiFi.localIP().toString().c_str());

  // Step 4: claim to backend
  Serial.println("Claiming to backend: " + apiUrl + "/api/device/pair");

  String apiKey = ""; int32_t deviceId = -1; String err = "";
  if (!claimToBackend(apiUrl, cleanToken, getHardwareId(), apiKey, deviceId, err)) {
    server.send(502, "text/html", errorHtml(err));
    return;
  }

  // Save to NVS
  saveConfig(ssid, pass, apiKey, apiUrl, deviceId);
  lastHeartbeat = 0; // trigger immediate first heartbeat after exiting AP
  lastSchedMinute = -1; // force schedule fetch on first tick after pairing
  Serial.printf("Saved config: device_id=%d key_len=%d url=%s\n", deviceId, apiKey.length(), apiUrl.c_str());

  // Success
  server.send(200, "text/html", successHtml(getApSsid()));
  exitAt = millis() + AP_TIMEOUT_EXIT_MS;
}

void exitProvisioningMode() {
  Serial.println("Exiting provisioning mode");
  server.stop();
  dnsServer.stop();
  exitAt = 0;
  apMode = false;
  WiFi.mode(WIFI_STA);
  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf("STA connected: IP %s\n", WiFi.localIP().toString().c_str());
    syncFromNtp();
  } else if (savedSSID.length() > 0) {
    if (connectSta(savedSSID, savedPass, CONNECT_TIMEOUT_MS)) {
      Serial.printf("STA connected: IP %s\n", WiFi.localIP().toString().c_str());
      syncFromNtp();
    } else {
      Serial.println("STA connection failed — will retry in loop");
    }
  }
}

// ------------------------------------------------ feeding cycle
// Waktu WIB saat ini: RTC bila valid, fallback system time + offset NTP
DateTime nowWib() { return rtcTimeValid ? rtc.now() : DateTime(time(nullptr) + NTP_OFFSET_S); }

void loadSchedulesNvs() {
  prefs.begin("scheds", true);
  SchedBlob b;
  size_t len = prefs.getBytes("blob", &b, sizeof(b));
  prefs.end();
  if (len == sizeof(b) && b.ver == SCHED_BLOB_VER && b.count <= MAX_SCHEDS) {
    nScheds = b.count;
    for (int i = 0; i < nScheds; i++) scheds[i] = b.slots[i];
    Serial.printf("Schedules loaded from NVS: %d\n", nScheds);
  }
}

void saveSchedulesNvs() {
  SchedBlob b = { SCHED_BLOB_VER, (uint8_t)nScheds, {} };
  for (int i = 0; i < nScheds; i++) b.slots[i] = scheds[i];
  prefs.begin("scheds", false);
  prefs.putBytes("blob", &b, sizeof(b));
  prefs.end();
}

void fetchSchedules() {
  int code = 0; String response = "";
  httpRequest(savedApiUrl + "/api/device/schedules", "GET", "", &code, &response, savedApiKey);
  if (code != 200) { Serial.printf("Schedule fetch failed: %d\n", code); return; }
  JsonDocument doc;
  if (deserializeJson(doc, response)) return;
  JsonArray arr = doc.as<JsonArray>();
  SchedSlot tmp[MAX_SCHEDS]; int tmpCount = 0;
  for (JsonObject o : arr) {
    if (tmpCount >= MAX_SCHEDS) break;
    String ft = o["feed_time"].as<String>();  // "HH:MM"
    int sep = ft.indexOf(':');
    if (sep <= 0) continue;
    tmp[tmpCount] = { o["id"].as<int32_t>(), ft.substring(0, sep).toInt() * 60 + ft.substring(sep + 1).toInt() };
    tmpCount++;
  }
  if (arr.size() > (size_t)MAX_SCHEDS) Serial.printf("Schedules truncated: %u > %d\n", arr.size(), MAX_SCHEDS);
  bool changed = (tmpCount != nScheds) ||
                 (tmpCount > 0 && memcmp(tmp, scheds, tmpCount * sizeof(SchedSlot)) != 0);
  if (!changed) { Serial.printf("Schedules unchanged: %d\n", nScheds); return; }
  for (int i = 0; i < tmpCount; i++) scheds[i] = tmp[i];
  nScheds = tmpCount;
  saveSchedulesNvs();
  Serial.printf("Schedules updated (RAM+NVS): %d\n", nScheds);
}

void enqueueOfflineFeed(int32_t schedId, uint32_t wibEpoch, float dispensedG) {
  if (offCount == OFFLINE_QUEUE_SIZE) {
    Serial.printf("Offline FIFO full, dropping oldest sched=%d\n", offQueue[offHead].schedId);
    offHead = (offHead + 1) % OFFLINE_QUEUE_SIZE;
    offCount--;
  }
  offQueue[(offHead + offCount) % OFFLINE_QUEUE_SIZE] = { schedId, wibEpoch, dispensedG };
  offCount++;
  Serial.printf("Offline FIFO queued sched=%d (count=%u)\n", schedId, offCount);
}

void flushOfflineQueue() {
  if (offCount == 0 || WiFi.status() != WL_CONNECTED || savedApiKey.length() == 0) return;
  if (offNextTry != 0 && (int32_t)(millis() - offNextTry) < 0) return;
  OfflineFeed& f = offQueue[offHead];
  String body = String("{\"schedule_id\":") + f.schedId
              + ",\"scheduled_at\":\"" + isoWib(DateTime(f.wibEpoch))
              + "\",\"dispensed_g\":" + String(f.dispensedG, 1) + "}";
  int code = 0;
  httpRequest(savedApiUrl + "/api/device/feedings", "POST", body, &code, nullptr, savedApiKey);
  Serial.printf("Offline FIFO flush sched=%d -> %d\n", f.schedId, code);
  if (code == 201 || code == 409 || code == 400 || code == 404) {
    offHead = (offHead + 1) % OFFLINE_QUEUE_SIZE;
    offCount--;
    offNextTry = 0;
  } else {
    if (code == 401) consecutiveUnauthorized++;
    offNextTry = millis() + OFFLINE_RETRY_MS;
  }
}

float bowlWeight() {
  if (!scale.is_ready()) return NAN;
  float v = scale.get_units(3);
  return isnan(v) ? NAN : max(0.0f, v);
}

float hopperPct() {
  float buf[HOPPER_SAMPLES];
  int n = 0;
  for (int i = 0; i < HOPPER_SAMPLES; i++) {
    if (i > 0) delay(HOPPER_SAMPLE_GAP_MS);
    if (i % 5 == 0) esp_task_wdt_reset();
    digitalWrite(TRIG_PIN, LOW); delayMicroseconds(2);
    digitalWrite(TRIG_PIN, HIGH); delayMicroseconds(10);
    digitalWrite(TRIG_PIN, LOW);
    long dur = pulseIn(ECHO_PIN, HIGH, 30000);
    if (dur > 0) {
      float cm = dur * 0.0343f / 2.0f;
      int k = n++;
      while (k > 0 && buf[k - 1] > cm) { buf[k] = buf[k - 1]; k--; }
      buf[k] = cm;
    }
  }
  if (n == 0) return -1;
  float cm = (n & 1) ? buf[n / 2] : 0.5f * (buf[n / 2 - 1] + buf[n / 2]);
  float pct = (HOPPER_EMPTY_CM - cm) * 100.0f / (HOPPER_EMPTY_CM - HOPPER_FULL_CM);
  return constrain(pct, 0.0f, 100.0f);
}

String isoWib(const DateTime& t) {
  char buf[32];
  snprintf(buf, sizeof(buf), "%04d-%02d-%02dT%02d:%02d:%02d+07:00",
           t.year(), t.month(), t.day(), t.hour(), t.minute(), t.second());
  return String(buf);
}

void runFeedingCycle() {
  if (!rtcTimeValid && !ntpSynced) return; // jam belum sinkron: jangan dispense dengan waktu salah
  DateTime t = nowWib();
  int curMinute = t.hour() * 60 + t.minute();
  if (WiFi.status() == WL_CONNECTED && savedApiKey.length() > 0 && curMinute != lastSchedMinute) {
    lastSchedMinute = curMinute; // set sebelum fetch: hindari retry tiap tick saat gagal
    fetchSchedules();
    t = nowWib(); // re-read: fetch blocking bisa melintasi batas menit
    lastSchedMinute = t.hour() * 60 + t.minute();
  }
  int dayKey = t.year() * 10000 + t.month() * 100 + t.day();
  if (dayKey != dispensedDay) {
    dispensedDay = dayKey;
    for (int i = 0; i < MAX_SCHEDS; i++) dispensedIds[i] = -1;
  }
  flushOfflineQueue();
  int minute = t.hour() * 60 + t.minute();
  for (int i = 0; i < nScheds; i++) {
    bool done = false;
    for (int j = 0; j < MAX_SCHEDS; j++) if (dispensedIds[j] == scheds[i].id) { done = true; break; }
    if (done || minute != scheds[i].minute) continue; // fire hanya di menit persis slot (anti double-dispense pasca reboot)
    for (int j = 0; j < MAX_SCHEDS; j++) if (dispensedIds[j] < 0) { dispensedIds[j] = scheds[i].id; break; }
    float before = bowlWeight();
    feederServo.write(SERVO_OPEN_ANGLE);
    if (!isnan(before)) {
      unsigned long t0 = millis();
      float stopDelta = max(0.0f, TARGET_FEED_G - DISPENSE_EARLY_CUTOFF_G);
      while (millis() - t0 < SERVO_MAX_OPEN_MS) {
        delay(100);
        esp_task_wdt_reset();
        float w = bowlWeight();
        if (!isnan(w) && (w - before) >= stopDelta) break;
      }
    } else {
      delay(SERVO_OPEN_MS);
    }
    feederServo.write(0);
    delay(POST_CLOSE_SETTLE_MS);
    esp_task_wdt_reset();
    float after = bowlWeight();
    float dispensed;
    if (!isnan(before) && !isnan(after)) {
      dispensed = max(0.0f, after - before);
    } else {
      dispensed = TARGET_FEED_G;
      Serial.printf("Feed: HX711 unready, dispensed_g fallback %.1fg (unmeasured)\n", TARGET_FEED_G);
    }
    uint32_t wibEpoch = t.unixtime();
    if (WiFi.status() != WL_CONNECTED || savedApiKey.length() == 0) {
      enqueueOfflineFeed(scheds[i].id, wibEpoch, dispensed);
      continue;
    }
    String body = String("{\"schedule_id\":") + scheds[i].id
                + ",\"scheduled_at\":\"" + isoWib(t)
                + "\",\"dispensed_g\":" + String(dispensed, 1) + "}";
    int code = 0; String response = "";
    httpRequest(savedApiUrl + "/api/device/feedings", "POST", body, &code, &response, savedApiKey);
    Serial.printf("Feed sched=%d dispensed=%.1fg POST -> %d\n", scheds[i].id, dispensed, code);
    if (code == 201) {
      JsonDocument doc;
      if (!deserializeJson(doc, response)) {
        int32_t fid = doc["id"].as<int32_t>();
        if (isnan(before)) {
          Serial.printf("Feed %d: no before measurement, skipping leftover tracking\n", fid);
        } else {
          int slot = -1, oldest = 0;
          for (int j = 0; j < MAX_SCHEDS; j++) {
            if (pending[j].id < 0 && slot < 0) slot = j;
            if (pending[j].at < pending[oldest].at) oldest = j;
          }
          if (slot < 0) { slot = oldest; Serial.printf("Pending buffer full, evicting feed %d\n", pending[oldest].id); }
          pending[slot] = { fid, millis(), 0, before, dispensed };
        }
      }
    } else if (code <= 0 || code >= 500 || code == 401) {
      if (code == 401) consecutiveUnauthorized++;
      enqueueOfflineFeed(scheds[i].id, wibEpoch, dispensed);
    }
  }
  for (int j = 0; j < MAX_SCHEDS; j++) {
    if (pending[j].id < 0 || millis() - pending[j].at < LEFTOVER_WAIT_MS) continue;
    if (pending[j].nextTry != 0 && (int32_t)(millis() - pending[j].nextTry) < 0) continue;
    float w = bowlWeight();
    if (isnan(w)) { pending[j].nextTry = millis() + 60000UL; continue; }
    float leftover = constrain(max(0.0f, w - pending[j].before), 0.0f, pending[j].dispensed);
    int code = 0;
    httpRequest(savedApiUrl + "/api/device/feedings/" + String(pending[j].id), "PATCH",
                String("{\"leftover_g\":") + String(leftover, 1) + "}", &code, nullptr, savedApiKey);
    Serial.printf("Leftover PATCH %d -> %d\n", pending[j].id, code);
    if (code == 200 || code == 400 || code == 404) {
      pending[j].id = -1;
    } else {
      if (code == 401) consecutiveUnauthorized++;
      pending[j].nextTry = millis() + 60000UL;
    }
  }
}

String buildReadingBody() {
  float w = bowlWeight();
  float h = hopperPct();
  String body = "{";
  bool any = false;
  if (!isnan(w)) { body += "\"bowl_weight_g\":" + String(w, 1); any = true; }
  if (h >= 0) { if (any) body += ","; body += "\"hopper_level_pct\":" + String(h, 0); any = true; }
  body += "}";
  return any ? body : String("{}");
}

// ------------------------------------------------ sensors (minimal)

void readWeight() {
  if (!scale.is_ready()) { Serial.println("weight: HX711 not ready"); return; }
  float w = scale.get_units();
  Serial.printf("weight: %.1f g\n", w);
}

// ------------------------------------------------ commands
void handleCommand(const String& cmd) {
  if (cmd == "t" || cmd == "tare") {
    if (!scale.is_ready()) { Serial.println("tare: HX711 not ready"); return; }
    scale.tare(15);
    prefs.begin("calib", false);
    prefs.putLong("offset", scale.get_offset());
    prefs.end();
    Serial.println("Tare done (saved)");
    readWeight();
  } else if (cmd == "c" || cmd == "calibrate") {
    if (!scale.is_ready()) { Serial.println("calibrate: HX711 not ready"); return; }
    scale.calibrate_scale(REF_WEIGHT_G, 15);
    float s = scale.get_scale();
    if (!isfinite(s) || s == 0.0f) {
      Serial.println("calibrate: invalid scale factor, not saved");
      return;
    }
    prefs.begin("calib", false);
    prefs.putFloat("scale", s);
    prefs.putLong("offset", scale.get_offset());
    prefs.end();
    Serial.printf("Calibrated: factor=%.4f (saved)\n", s);
    readWeight();
  } else if (cmd == "n" || cmd == "ntp") {
    syncFromNtp();
  } else if (cmd == "reset") {
    Serial.println("Factory reset -> entering AP provisioning mode");
    clearPairingConfig();
    enterProvisioningMode();
  } else if (cmd == "status") {
    Serial.printf("WiFi=%d apMode=%d device=%d rtc=%d hx711=%d ntp=%d\n",
                  WiFi.status(), apMode, savedDeviceId, rtcOk, scale.is_ready(), ntpSynced);
  } else if (cmd == "help") {
    Serial.println("Commands: t (tare), c (calibrate), n (ntp), status, reset, help");
  } else {
    Serial.println("Unknown command. Type 'help'.");
  }
}

// ------------------------------------------------ setup/loop
void setup() {
  Serial.begin(115200);
  Serial.setTimeout(50);
  WiFi.persistent(false);
  delay(1000);
  Serial.println("\nPawFeeder — unified firmware");
  esp_task_wdt_config_t wdtCfg = { .timeout_ms = 30000, .idle_core_mask = 0, .trigger_panic = true };
  esp_task_wdt_reconfigure(&wdtCfg);
  esp_task_wdt_add(NULL);

  secure.useBuiltinCACertBundle();
  secure.setHandshakeTimeout(10);
  http.setReuse(true);
  for (int i = 0; i < MAX_SCHEDS; i++) pending[i].id = -1;

  pinMode(BOOT_BTN_PIN, INPUT_PULLUP);
  pinMode(STATUS_LED_PIN, OUTPUT);
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  feederServo.attach(SERVO_PIN);

  Wire.begin(SDA_PIN, SCL_PIN);
  rtcOk = rtc.begin(&Wire);   // guarded — no hardware required
  rtcTimeValid = rtcOk && !rtc.lostPower(); // lostPower: RTC ada tapi waktu tak valid — NTP akan set kemudian

  scale.begin(HX_DT, HX_SCK, true);   // fastProcessor: 240MHz butuh delayMicroseconds di _shiftIn
  scale.set_median_mode();
  if (scale.is_ready()) {
    Serial.println("HX711 ready");
  } else {
    Serial.println("HX711 not ready — load cell may be absent");
  }

  bool hasCreds = loadConfig();

  if (hasCreds) {
    loadSchedulesNvs();
    // FW-02: STA boot directly — NO AP window after pairing
    WiFi.mode(WIFI_STA);
    if (connectSta(savedSSID, savedPass, CONNECT_TIMEOUT_MS)) {
      Serial.printf("STA connected: IP %s\n", WiFi.localIP().toString().c_str());
      syncFromNtp();
    } else {
      Serial.println("WiFi failed on boot — will retry in loop");
    }
  } else {
    enterProvisioningMode();
  }

  Serial.println("Commands: t (tare), c (calibrate), n (ntp), status, reset, help");
}

void loop() {
  esp_task_wdt_reset();
  // Button handling (fire ONCE per >= 5s hold until button released)
  if (digitalRead(BOOT_BTN_PIN) == LOW) {
    if (bootHoldStart == 0) bootHoldStart = millis();
    if (!bootResetTriggered && millis() - bootHoldStart >= 5000) {
      bootResetTriggered = true;
      Serial.println("BOOT held 5s -> entering pairing mode");
      clearPairingConfig();
      enterProvisioningMode();
      return;
    }
  } else {
    bootHoldStart = 0;
    bootResetTriggered = false;
  }

  updateStatusLed();

  // Serial commands (case-insensitive)
  if (Serial.available() > 0) {
    String line = Serial.readStringUntil('\n');
    line.trim();
    line.toLowerCase();
    if (line.length() > 0) handleCommand(line);
  }

  // AP mode
  if (apMode) {
    dnsServer.processNextRequest();
    server.handleClient();
    if (exitAt > 0 && (int32_t)(millis() - exitAt) >= 0) exitProvisioningMode();
    return;
  }

  // Normal mode
  if (savedApiUrl.length() == 0) savedApiUrl = DEFAULT_API_BASE_URL;

  // Reconnect
  if (WiFi.status() != WL_CONNECTED) {
    secure.stop();
    ntpSynced = false;
    lastNtpAttempt = 0;
    if (millis() - lastReconnect > RECONNECT_MS && savedSSID.length() > 0) {
      lastReconnect = millis();
      WiFi.begin(savedSSID.c_str(), savedPass.c_str()); // non-blocking; stack auto-reconnect sendiri
    }
  } else if (!ntpSynced && (lastNtpAttempt == 0 || millis() - lastNtpAttempt >= 60000)) {
    syncFromNtp();
  }
  // Feeding cycle + leftover follow-up
  runFeedingCycle();

  // Heartbeat (immediate on first tick, then every HEARTBEAT_MS)
  if (WiFi.status() == WL_CONNECTED && savedApiKey.length() > 0 &&
      (lastHeartbeat == 0 || millis() - lastHeartbeat >= HEARTBEAT_MS)) {
    lastHeartbeat = millis();
    String body = buildReadingBody();
    String url = savedApiUrl + "/api/device/readings";
    int code = 0;
    httpRequest(url, "POST", body, &code, nullptr, savedApiKey);
    Serial.printf("Heartbeat POST /api/device/readings -> %d\n", code);
    if (code == 401) {
      consecutiveUnauthorized++;
      if (consecutiveUnauthorized >= 3) {
        Serial.println("401 x3 -> unpair recovery: clearing creds + AP mode");
        clearPairingConfig();
        enterProvisioningMode();
        return;
      }
    } else {
      consecutiveUnauthorized = 0;
    }
  }
}
