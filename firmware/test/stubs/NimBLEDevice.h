#pragma once
#include <string>
#include <cstdint>
#include <cstddef>
#define ESP_PWR_LVL_P3 3
#define BLE_HS_IO_NO_INPUT_OUTPUT 3
namespace NIMBLE_PROPERTY { enum : uint32_t { READ = 1, WRITE = 2, NOTIFY = 4 }; }
class NimBLEServer;
class NimBLECharacteristic;
struct NimBLEServerCallbacks { virtual ~NimBLEServerCallbacks() {} virtual void onConnect(NimBLEServer *) {} virtual void onDisconnect(NimBLEServer *) {} };
struct NimBLECharacteristicCallbacks { virtual ~NimBLECharacteristicCallbacks() {} virtual void onWrite(NimBLECharacteristic *) {} };
class NimBLECharacteristic { public: void setCallbacks(NimBLECharacteristicCallbacks *) {} std::string getValue() { return {}; } void setValue(const uint8_t *, size_t) {} void notify() {} };
class NimBLEService { public: NimBLECharacteristic *createCharacteristic(const char *, uint32_t) { static NimBLECharacteristic c; return &c; } bool start() { return true; } };
class NimBLEServer { public: void setCallbacks(NimBLEServerCallbacks *) {} NimBLEService *createService(const char *) { static NimBLEService s; return &s; } };
class NimBLEAdvertising { public: void addServiceUUID(const char *) {} void setName(const char *) {} bool start() { return true; } };
struct NimBLEDevice {
  static void init(const char *) {} static void setPower(int) {} static void setSecurityAuth(bool, bool, bool) {} static void setSecurityIOCap(int) {}
  static NimBLEServer *createServer() { static NimBLEServer s; return &s; } static NimBLEAdvertising *getAdvertising() { static NimBLEAdvertising a; return &a; } static bool startAdvertising() { return true; }
};
