// Vesprel Patch BLE protocol v1. Must match shared/protocol.js (checked by test/protocol-header.test.js).
#ifndef VESPREL_PROTOCOL_H
#define VESPREL_PROTOCOL_H

#define LP_DEVICE_NAME     "Vesprel Patch"
#define LP_SERVICE_UUID    "7a1e0001-5665-7370-7265-6c5061746368"
#define LP_COMMAND_UUID    "7a1e0002-5665-7370-7265-6c5061746368"
#define LP_TELEMETRY_UUID  "7a1e0003-5665-7370-7265-6c5061746368"

#define LP_OP_START     0x01  /* [01, heat 0-3, mode 0-2, level 0-10, minutes LE16] */
#define LP_OP_STOP      0x02
#define LP_OP_PAUSE     0x03
#define LP_OP_RESUME    0x04
#define LP_OP_SET_TENS  0x05  /* [05, level 1-10] */
#define LP_OP_NUDGE     0x06

#define LP_FLAG_SKIN_CONTACT 0x01
#define LP_FLAG_PAIRING      0x02
#define LP_FLAG_CHARGING     0x04
#define LP_FLAG_RUNNING      0x08
#define LP_FLAG_HEAT_CUTOFF  0x10
#define LP_FLAG_SENSOR_FAULT 0x20
#define LP_FLAG_LOW_BATTERY  0x40
#define LP_FLAG_PAUSED       0x80

#endif
