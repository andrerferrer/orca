#ifndef ORCA_MAC_PEER_OBSERVATION_H
#define ORCA_MAC_PEER_OBSERVATION_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define ORCA_MAC_PEER_MAX_ANCESTORS 32

typedef struct {
  int32_t pid;
  int32_t parent_pid;
  uint64_t start_seconds;
  uint32_t start_microseconds;
} OrcaMacProcessIdentity;

typedef struct {
  size_t count;
  OrcaMacProcessIdentity chain[ORCA_MAC_PEER_MAX_ANCESTORS];
} OrcaMacPeerObservation;

/* False for a process that is gone, stopped or exiting. */
bool orca_mac_process_identity(int32_t pid, OrcaMacProcessIdentity *out);

/* host_root must come from PTY-owner state; this observation grants no session authority. */
bool orca_mac_peer_observe(int accepted_fd, OrcaMacProcessIdentity host_root,
                           OrcaMacPeerObservation *out);
bool orca_mac_peer_observation_equal(const OrcaMacPeerObservation *left,
                                      const OrcaMacPeerObservation *right);

#endif
