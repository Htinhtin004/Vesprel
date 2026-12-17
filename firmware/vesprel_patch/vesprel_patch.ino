// Vesprel Patch firmware, prototype for ESP32-C3 (Arduino core 3.x + NimBLE-Arduino 1.4.x).
//
// Status: written against the protocol and safety core, NOT yet compiled or run on
// hardware. The safety logic itself (safety_core.c) is compiled and tested on the
// host against firmware/test/safety_vectors.txt. Pin numbers are placeholders for
// the first engineering (EVT) board.
//
// Production plan: nRF52840 (lower power), same safety_core.c and protocol.

#include <Arduino.h>
#include <Wire.h>
#include <NimBLEDevice.h>
#include <esp_task_wdt.h>
#include "safety_core.h"
#include "protocol.h"

// ----------------------------------------------------------------- pins (EVT placeholders)
static const int PIN_HEAT_PWM   = 2;   // heater MOSFET gate (PWM)
static const int PIN_HEAT_EN    = 3;   // separate high-side load switch: the safety cut-off opens this
static const int PIN_TENS_A     = 4;   // H-bridge leg A
static const int PIN_TENS_B     = 5;   // H-bridge leg B
static const int PIN_TENS_BOOST = 6;   // isolated boost converter enable
static const int PIN_TENS_ISET  = 7;   // current set-point (PWM → RC → current limiter)
static const int PIN_CONTACT    = 0;   // ADC: electrode contact sense
static const int PIN_NTC        = 1;   // ADC: heater element NTC
static const int PIN_VBAT       = 10;  // ADC: battery divider (1:2)
static const int PIN_CHG        = 20;  // charger STAT, active low
static const int PIN_BUTTON     = 9;   // pod button, active low
static const int PIN_VIBE       = 21;  // vibration motor
static const int PIN_LED_R = 18, PIN_LED_G = 19, PIN_LED_B = 8;
static const uint8_t TMP117_ADDR = 0x48;

// ----------------------------------------------------------------- state
struct Session {
  bool running = false, paused = false;
  uint8_t heat = 0, mode = 0, level = 0;
  uint32_t limit_s = 0, elapsed_s = 0, paused_s = 0;
  float integral = 0;
  lp_latch_t latch = { false, false };
} S;

static volatile bool g_connected = false;
static volatile bool g_pairing = false;
static uint32_t g_pairingUntil = 0;
static uint8_t g_seq = 0;
static int32_t g_skin = 0, g_element = 0;    // °C ×100
static bool g_skinOk = false, g_elementOk = false, g_contact = false, g_charging = false;
static uint8_t g_battery = 0;
static volatile bool g_tensOutput = false;
static uint8_t g_tensLevel = 0, g_tensMode = 0;
static NimBLECharacteristic *g_telemetry = nullptr;
static hw_timer_t *g_tensTimer = nullptr;

// ----------------------------------------------------------------- sensors
static bool readTmp117(int32_t *c100) {
  Wire.beginTransmission(TMP117_ADDR);
  Wire.write(0x00);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom((int)TMP117_ADDR, 2) != 2) return false;
  int16_t raw = (int16_t)((Wire.read() << 8) | Wire.read());
  if (raw == (int16_t)0x8000) return false;          // power-on reset value: no conversion yet
  *c100 = (int32_t)((raw * 78125L) / 100000L);       // 7.8125 m°C per LSB → hundredths of °C
  return true;
}

static bool readNtc(int32_t *c100) {
  // 10 k NTC (B = 3950) on a 10 k divider to 3.3 V.
  int mv = analogReadMilliVolts(PIN_NTC);
  if (mv < 50 || mv > 3250) return false;            // open or shorted thermistor
  float r = 10000.0f * mv / (3300.0f - mv);
  float t = 1.0f / (1.0f / 298.15f + logf(r / 10000.0f) / 3950.0f) - 273.15f;
  *c100 = (int32_t)lroundf(t * 100.0f);
  return true;
}

static uint8_t readBattery() {
  int mv = analogReadMilliVolts(PIN_VBAT) * 2;       // 1:2 divider
  int pct = (mv - 3300) * 100 / (4150 - 3300);       // simple linear map; fuel gauge IC in production
  return (uint8_t)constrain(pct, 0, 100);
}

// ----------------------------------------------------------------- outputs
static void heaterOff() { ledcWrite(PIN_HEAT_PWM, 0); digitalWrite(PIN_HEAT_EN, LOW); }

static void tensOff() {
  g_tensOutput = false;
  digitalWrite(PIN_TENS_A, LOW); digitalWrite(PIN_TENS_B, LOW);
  digitalWrite(PIN_TENS_BOOST, LOW); ledcWrite(PIN_TENS_ISET, 0);
}

// 100 Hz biphasic pulses, 200 µs per phase. Burst mode: 7 pulses every 500 ms.
static void IRAM_ATTR onTensTick() {
  static uint16_t tick = 0;
  tick = (tick + 1) % 50;
  if (!g_tensOutput) return;
  if (g_tensMode == 2 && tick >= 7) return;
  digitalWrite(PIN_TENS_A, HIGH); delayMicroseconds(200); digitalWrite(PIN_TENS_A, LOW);
  delayMicroseconds(20);
  digitalWrite(PIN_TENS_B, HIGH); delayMicroseconds(200); digitalWrite(PIN_TENS_B, LOW);
}

static void setLed(uint8_t r, uint8_t g, uint8_t b) { ledcWrite(PIN_LED_R, r); ledcWrite(PIN_LED_G, g); ledcWrite(PIN_LED_B, b); }

static void vibrate(int ms) { digitalWrite(PIN_VIBE, HIGH); delay(ms); digitalWrite(PIN_VIBE, LOW); }

static void stopSession() {
  S.running = false; S.paused = false;
  heaterOff(); tensOff();
}

// ----------------------------------------------------------------- BLE
class ServerCb : public NimBLEServerCallbacks {
  void onConnect(NimBLEServer *) override { g_connected = true; }
  void onDisconnect(NimBLEServer *) override {
    g_connected = false;
    stopSession();                                   // rule: link lost → everything off
    NimBLEDevice::startAdvertising();
  }
};

// Commands arrive on the NimBLE host task. TODO(EVT): hand them to the control loop through a FreeRTOS queue
// instead of writing the shared Session directly.
class CommandCb : public NimBLECharacteristicCallbacks {
  void onWrite(NimBLECharacteristic *c) override {
    std::string v = c->getValue();
    const uint8_t *b = (const uint8_t *)v.data();
    size_t n = v.size();
    if (n == 0) return;
    switch (b[0]) {
      case LP_OP_START: {
        if (n != 6) return;
        lp_command_t cmd = lp_clamp_command(b[1], b[2], b[3], (uint16_t)(b[4] | (b[5] << 8)));
        if (!cmd.valid) return;
        S = Session();
        S.running = true; S.heat = cmd.heat; S.mode = cmd.mode; S.level = cmd.level; S.limit_s = cmd.minutes * 60u;
        break;
      }
      case LP_OP_STOP: if (n == 1) stopSession(); break;
      case LP_OP_PAUSE: if (n == 1 && S.running) S.paused = true; break;
      case LP_OP_RESUME: if (n == 1) { S.paused = false; S.paused_s = 0; } break;
      case LP_OP_SET_TENS: if (n == 2 && S.running && S.mode) S.level = constrain(b[1], 1, LP_MAX_TENS); break;
      case LP_OP_NUDGE: if (n == 1) vibrate(250); break;
      default: break;
    }
  }
};

static void setupBle() {
  NimBLEDevice::init(LP_DEVICE_NAME);
  NimBLEDevice::setPower(ESP_PWR_LVL_P3);
  // LE Secure Connections, bonding, no I/O capability (Just Works) during the 60 s pairing window.
  // TODO(EVT): reject new bonds outside the pairing window and accept commands from bonded peers only.
  NimBLEDevice::setSecurityAuth(true, false, true);
  NimBLEDevice::setSecurityIOCap(BLE_HS_IO_NO_INPUT_OUTPUT);
  NimBLEServer *server = NimBLEDevice::createServer();
  server->setCallbacks(new ServerCb());
  NimBLEService *svc = server->createService(LP_SERVICE_UUID);
  NimBLECharacteristic *cmd = svc->createCharacteristic(LP_COMMAND_UUID, NIMBLE_PROPERTY::WRITE);
  cmd->setCallbacks(new CommandCb());
  g_telemetry = svc->createCharacteristic(LP_TELEMETRY_UUID, NIMBLE_PROPERTY::READ | NIMBLE_PROPERTY::NOTIFY);
  svc->start();
  NimBLEAdvertising *adv = NimBLEDevice::getAdvertising();
  adv->addServiceUUID(LP_SERVICE_UUID);
  adv->setName(LP_DEVICE_NAME);
  adv->start();
}

// ----------------------------------------------------------------- button
static void pollButton() {
  static uint32_t downAt = 0;
  static bool down = false;
  bool pressed = digitalRead(PIN_BUTTON) == LOW;
  uint32_t now = millis();
  if (pressed && !down) { down = true; downAt = now; }
  if (!pressed && down) {
    down = false;
    uint32_t held = now - downAt;
    if (held >= 5000) { g_pairing = true; g_pairingUntil = now + 60000; }
    else if (held >= 2000) stopSession();
    else if (held >= 30 && S.running) S.paused = !S.paused;
  }
  if (g_pairing && now > g_pairingUntil) g_pairing = false;
}

// ----------------------------------------------------------------- 1 Hz control loop
static void controlTick() {
  g_skinOk = readTmp117(&g_skin);
  g_elementOk = readNtc(&g_element);
  g_contact = analogReadMilliVolts(PIN_CONTACT) > 150;
  g_charging = digitalRead(PIN_CHG) == LOW;
  g_battery = readBattery();

  if (S.running) {
    lp_inputs_t in = { g_skin, g_element, g_skinOk, g_elementOk, g_contact, g_connected, g_charging, g_battery, S.elapsed_s, S.limit_s, S.heat, S.level };
    lp_decision_t d = lp_evaluate(&in, &S.latch);
    if (d.stop) { stopSession(); }
    else {
      static const int16_t targets[4] = { 0, 3800, 3900, 4050 };
      if (d.heat_allowed && !S.paused && S.heat) {
        float err = (targets[S.heat] - g_skin) / 100.0f;
        float ff = 0.09f * ((targets[S.heat] - 3460) / 100.0f);   // feed-forward duty, tuned at G1 on the skin model
        float u = ff + 0.30f * err + 0.004f * S.integral;
        if (u > 0 && u < 1) S.integral = constrain(S.integral + err, -60.0f, 60.0f);
        if (g_element > 4650) u = min(u, max(0.0f, (4750 - g_element) / 100.0f) * 0.4f);
        digitalWrite(PIN_HEAT_EN, HIGH);
        ledcWrite(PIN_HEAT_PWM, (uint32_t)(constrain(u, 0.0f, 1.0f) * 1023));
      } else heaterOff();

      if (d.tens_allowed && !S.paused && S.mode) {
        digitalWrite(PIN_TENS_BOOST, HIGH);
        ledcWrite(PIN_TENS_ISET, S.level * 100);                  // hardware limiter caps current regardless
        g_tensMode = S.mode; g_tensLevel = S.level; g_tensOutput = true;
      } else tensOff();

      if (S.paused) { if (++S.paused_s >= 600) stopSession(); }
      else S.elapsed_s++;
    }
  } else { heaterOff(); tensOff(); }

  // halo light
  if (g_pairing) setLed(0, 80, 255);
  else if (S.latch.skin || S.latch.element || !g_skinOk) setLed((millis() / 250) % 2 ? 255 : 0, 0, 30);
  else if (S.running && S.mode) setLed(120, 60, 255);
  else if (S.running) setLed(255, 140, 20);
  else setLed(0, 0, 0);

  // telemetry
  if (g_connected && g_telemetry) {
    uint8_t flags = 0;
    if (g_contact) flags |= LP_FLAG_SKIN_CONTACT;
    if (g_pairing) flags |= LP_FLAG_PAIRING;
    if (g_charging) flags |= LP_FLAG_CHARGING;
    if (S.running) flags |= LP_FLAG_RUNNING;
    if (S.latch.skin || S.latch.element) flags |= LP_FLAG_HEAT_CUTOFF;
    if (!g_skinOk || !g_elementOk) flags |= LP_FLAG_SENSOR_FAULT;
    if (g_battery <= 15) flags |= LP_FLAG_LOW_BATTERY;
    if (S.paused) flags |= LP_FLAG_PAUSED;
    uint8_t p[12];
    int16_t skin = g_skinOk ? (int16_t)g_skin : (int16_t)-4000;
    int16_t elem = (int16_t)g_element;
    uint16_t left = S.running ? (uint16_t)(S.limit_s - S.elapsed_s) : 0;
    p[0] = skin & 0xff; p[1] = (skin >> 8) & 0xff; p[2] = elem & 0xff; p[3] = (elem >> 8) & 0xff;
    p[4] = S.running ? S.heat : 0; p[5] = (S.running && g_tensOutput) ? S.level : 0; p[6] = S.running ? S.mode : 0;
    p[7] = g_battery; p[8] = flags; p[9] = ++g_seq; p[10] = left & 0xff; p[11] = (left >> 8) & 0xff;
    g_telemetry->setValue(p, sizeof p);
    g_telemetry->notify();
  }
}

void setup() {
  pinMode(PIN_HEAT_EN, OUTPUT); digitalWrite(PIN_HEAT_EN, LOW);
  ledcAttach(PIN_HEAT_PWM, 20000, 10); ledcWrite(PIN_HEAT_PWM, 0);
  pinMode(PIN_TENS_A, OUTPUT); pinMode(PIN_TENS_B, OUTPUT); pinMode(PIN_TENS_BOOST, OUTPUT);
  ledcAttach(PIN_TENS_ISET, 20000, 10);
  tensOff();
  pinMode(PIN_CHG, INPUT_PULLUP); pinMode(PIN_BUTTON, INPUT_PULLUP); pinMode(PIN_VIBE, OUTPUT);
  ledcAttach(PIN_LED_R, 1000, 8); ledcAttach(PIN_LED_G, 1000, 8); ledcAttach(PIN_LED_B, 1000, 8);
  analogReadResolution(12);
  Wire.begin();
  g_tensTimer = timerBegin(1000000);                  // 1 MHz
  timerAttachInterrupt(g_tensTimer, &onTensTick);
  timerAlarm(g_tensTimer, 10000, true, 0);            // every 10 ms = 100 Hz
  esp_task_wdt_config_t wdt = { .timeout_ms = 3000, .idle_core_mask = 0, .trigger_panic = true };
  esp_task_wdt_reconfigure(&wdt);
  esp_task_wdt_add(NULL);
  setupBle();
}

void loop() {
  static uint32_t last = 0;
  pollButton();
  if (millis() - last >= 1000) { last += 1000; controlTick(); }
  esp_task_wdt_reset();
  delay(10);
}
