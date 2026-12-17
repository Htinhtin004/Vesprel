// Minimal stand-ins for the Arduino-ESP32 API, ONLY for a host-side syntax check
// of vesprel_patch.ino (npm run check:firmware). Not a simulator.
#pragma once
#include <cstdint>
#include <cmath>
#include <string>
#include <algorithm>
#define IRAM_ATTR
#define HIGH 1
#define LOW 0
#define OUTPUT 1
#define INPUT_PULLUP 2
using std::min; using std::max;
template <class T, class L, class H> T constrain(T v, L lo, H hi) { return v < lo ? (T)lo : v > hi ? (T)hi : v; }
inline void pinMode(int, int) {}
inline void digitalWrite(int, int) {}
inline int digitalRead(int) { return 1; }
inline int analogReadMilliVolts(int) { return 1650; }
inline void analogReadResolution(int) {}
inline bool ledcAttach(int, uint32_t, uint8_t) { return true; }
inline bool ledcWrite(int, uint32_t) { return true; }
inline void delay(uint32_t) {}
inline void delayMicroseconds(uint32_t) {}
inline uint32_t millis() { return 0; }
struct hw_timer_t {};
inline hw_timer_t *timerBegin(uint32_t) { static hw_timer_t t; return &t; }
inline void timerAttachInterrupt(hw_timer_t *, void (*)()) {}
inline void timerAlarm(hw_timer_t *, uint64_t, bool, uint64_t) {}
