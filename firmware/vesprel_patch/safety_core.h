// Vesprel Patch safety core: pure C, no hardware access, so it compiles for the
// ESP32-C3 / nRF52840 and for a desktop test harness alike.
// Mirrored in JavaScript by shared/rules.js; both run firmware/test/safety_vectors.txt.
#ifndef VESPREL_SAFETY_CORE_H
#define VESPREL_SAFETY_CORE_H

#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define LP_SKIN_CUTOFF_C100        4200  /* 42.00 °C */
#define LP_ELEMENT_CUTOFF_C100     5000  /* 50.00 °C */
#define LP_SKIN_MIN_PLAUSIBLE      1500
#define LP_SKIN_MAX_PLAUSIBLE      6000
#define LP_ELEMENT_MIN_PLAUSIBLE   0
#define LP_ELEMENT_MAX_PLAUSIBLE   12000
#define LP_MAX_MINUTES             60
#define LP_MAX_MINUTES_LEVEL3      20
#define LP_MAX_HEAT                3
#define LP_MAX_MODE                2
#define LP_MAX_TENS                10
#define LP_LOW_BATTERY_PCT         5

typedef enum {
  LP_OK = 0,
  LP_SENSOR_FAULT = 1,
  LP_LINK_LOST = 2,
  LP_CHARGING = 3,
  LP_LOW_BATTERY = 4,
  LP_TIME_LIMIT = 5,
  LP_SKIN_OVERTEMP = 6,
  LP_ELEMENT_OVERTEMP = 7,
  LP_NO_CONTACT = 8
} lp_reason_t;

typedef struct {
  int32_t skin_c100;
  int32_t element_c100;
  bool skin_ok;
  bool element_ok;
  bool contact;
  bool link;
  bool charging;
  uint8_t battery_pct;
  uint32_t elapsed_s;
  uint32_t limit_s;
  uint8_t heat_level;
  uint8_t tens_level;
} lp_inputs_t;

typedef struct {
  bool skin;     /* skin cut-off tripped this session */
  bool element;  /* element cut-off tripped this session */
} lp_latch_t;

typedef struct {
  bool heat_allowed;
  bool tens_allowed;
  bool stop;
  lp_reason_t reason;
} lp_decision_t;

typedef struct {
  bool valid;
  uint8_t heat;
  uint8_t mode;
  uint8_t level;
  uint16_t minutes;
  bool clamped;
} lp_command_t;

/* Evaluate one control tick. Updates *latch. */
lp_decision_t lp_evaluate(const lp_inputs_t *in, lp_latch_t *latch);

/* Clamp a START command to the limits above. */
lp_command_t lp_clamp_command(uint8_t heat, uint8_t mode, uint8_t level, uint16_t minutes);

#ifdef __cplusplus
}
#endif
#endif
