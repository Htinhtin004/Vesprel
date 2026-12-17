#pragma once
#include <cstdint>
struct TwoWire { void begin() {} void beginTransmission(uint8_t) {} size_t write(uint8_t) { return 1; } uint8_t endTransmission(bool = true) { return 0; } uint8_t requestFrom(int, int) { return 2; } int read() { return 0; } };
static TwoWire Wire;
