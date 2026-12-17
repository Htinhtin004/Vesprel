// Host test for the firmware safety core: runs every line of safety_vectors.txt.
// Build and run:  npm run test:firmware   (gcc -std=c11 ... && ./a.out vectors)
#include <stdio.h>
#include <string.h>
#include "../vesprel_patch/safety_core.h"

int main(int argc, char **argv) {
  const char *path = argc > 1 ? argv[1] : "firmware/test/safety_vectors.txt";
  FILE *f = fopen(path, "r");
  if (!f) { fprintf(stderr, "cannot open %s\n", path); return 2; }
  char line[512];
  int lineno = 0, passed = 0, failed = 0;
  while (fgets(line, sizeof line, f)) {
    lineno++;
    if (line[0] == 'E') {
      int v[14], e[6];
      int n = sscanf(line, "E %d %d %d %d %d %d %d %d %d %d %d %d %d %d | %d %d %d %d %d %d",
                     &v[0], &v[1], &v[2], &v[3], &v[4], &v[5], &v[6], &v[7], &v[8], &v[9], &v[10], &v[11], &v[12], &v[13],
                     &e[0], &e[1], &e[2], &e[3], &e[4], &e[5]);
      if (n != 20) { fprintf(stderr, "line %d: parse error\n", lineno); failed++; continue; }
      lp_inputs_t in = { v[0], v[1], v[2], v[3], v[4], v[5], v[6], (uint8_t)v[7], (uint32_t)v[8], (uint32_t)v[9], (uint8_t)v[10], (uint8_t)v[11] };
      lp_latch_t latch = { v[12], v[13] };
      lp_decision_t d = lp_evaluate(&in, &latch);
      if (d.heat_allowed == e[0] && d.tens_allowed == e[1] && d.stop == e[2] && (int)d.reason == e[3] && latch.skin == e[4] && latch.element == e[5]) passed++;
      else {
        failed++;
        fprintf(stderr, "line %d FAIL: got %d %d %d %d %d %d\n", lineno, d.heat_allowed, d.tens_allowed, d.stop, d.reason, latch.skin, latch.element);
      }
    } else if (line[0] == 'C') {
      int v[4], e[6];
      int n = sscanf(line, "C %d %d %d %d | %d %d %d %d %d %d", &v[0], &v[1], &v[2], &v[3], &e[0], &e[1], &e[2], &e[3], &e[4], &e[5]);
      if (n != 10) { fprintf(stderr, "line %d: parse error\n", lineno); failed++; continue; }
      lp_command_t c = lp_clamp_command((uint8_t)v[0], (uint8_t)v[1], (uint8_t)v[2], (uint16_t)v[3]);
      if (c.valid == e[0] && c.heat == e[1] && c.mode == e[2] && c.level == e[3] && c.minutes == e[4] && c.clamped == e[5]) passed++;
      else {
        failed++;
        fprintf(stderr, "line %d FAIL: got %d %d %d %d %d %d\n", lineno, c.valid, c.heat, c.mode, c.level, c.minutes, c.clamped);
      }
    }
  }
  fclose(f);
  printf("firmware safety core: %d vectors passed, %d failed\n", passed, failed);
  return failed ? 1 : 0;
}
