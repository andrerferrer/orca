/* orca-caller-peer <pid> <start-seconds>: exits 0 only when the peer of the accepted Unix socket
 * on fd 3 descends from that exact process. Any other exit is no proof. */

#include "peer_observation.h"

#include <errno.h>
#include <stdlib.h>

#define ACCEPTED_FD 3

static bool parse_positive(const char *text, long long max, long long *out) {
  char *end = NULL;
  errno = 0;
  long long value = strtoll(text, &end, 10);
  if (errno != 0 || end == text || *end != '\0' || value <= 0 || value > max) return false;
  *out = value;
  return true;
}

int main(int argc, char **argv) {
  long long pid = 0, start_seconds = 0;
  if (argc != 3 || !parse_positive(argv[1], INT32_MAX, &pid) ||
      !parse_positive(argv[2], INT64_MAX, &start_seconds)) {
    return 2;
  }
  OrcaMacProcessIdentity root = {0};
  if (!orca_mac_process_identity((int32_t)pid, &root) ||
      root.start_seconds != (uint64_t)start_seconds) {
    return 1;
  }
  OrcaMacPeerObservation observation;
  return orca_mac_peer_observe(ACCEPTED_FD, root, &observation) ? 0 : 1;
}
