#include "peer_observation.h"

#include <bsm/libbsm.h>
#include <libproc.h>
#include <string.h>
#include <sys/proc.h>
#include <sys/proc_info.h>
#include <sys/socket.h>
#include <sys/un.h>

static bool live_token(audit_token_t *token) {
  char path[PROC_PIDPATHINFO_SIZE] = {0};
  return proc_pidpath_audittoken(token, path, sizeof(path)) > 0 && path[0] != '\0';
}

bool orca_mac_process_identity(int32_t pid, OrcaMacProcessIdentity *out) {
  struct proc_bsdinfo info = {0};
  if (pid <= 1 || proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &info, sizeof(info)) != sizeof(info) ||
      info.pbi_status == SIDL || info.pbi_status == SSTOP || info.pbi_status == SZOMB ||
      info.pbi_start_tvsec == 0) {
    return false;
  }
  *out = (OrcaMacProcessIdentity){pid, (int32_t)info.pbi_ppid, info.pbi_start_tvsec,
                                   info.pbi_start_tvusec};
  return true;
}

static bool same_process(OrcaMacProcessIdentity left, OrcaMacProcessIdentity right) {
  return left.pid == right.pid && left.parent_pid == right.parent_pid &&
         left.start_seconds == right.start_seconds &&
         left.start_microseconds == right.start_microseconds;
}

bool orca_mac_peer_observe(int accepted_fd, OrcaMacProcessIdentity host_root,
                           OrcaMacPeerObservation *out) {
  if (!out) return false;
  memset(out, 0, sizeof(*out));
  if (accepted_fd < 0 || host_root.pid <= 1 || host_root.start_seconds == 0) return false;

  audit_token_t token = {0};
  socklen_t token_length = sizeof(token);
  if (getsockopt(accepted_fd, SOL_LOCAL, LOCAL_PEERTOKEN, &token, &token_length) != 0 ||
      token_length != sizeof(token)) {
    return false;
  }
  pid_t peer_pid = audit_token_to_pid(token);
  if (peer_pid <= 1 || audit_token_to_pidversion(token) <= 0 || !live_token(&token)) return false;

  OrcaMacPeerObservation candidate = {0};
  pid_t pid = peer_pid;
  bool reached_root = false;
  for (size_t i = 0; i < ORCA_MAC_PEER_MAX_ANCESTORS; i++) {
    OrcaMacProcessIdentity process = {0};
    if (!orca_mac_process_identity(pid, &process)) return false;
    candidate.chain[candidate.count++] = process;
    if (pid == host_root.pid) {
      reached_root = same_process(process, host_root);
      break;
    }
    if (process.parent_pid <= 1) return false;
    pid = process.parent_pid;
  }
  if (!reached_root) return false;

  for (size_t i = 0; i < candidate.count; i++) {
    OrcaMacProcessIdentity current = {0};
    if (!orca_mac_process_identity(candidate.chain[i].pid, &current) ||
        !same_process(candidate.chain[i], current)) {
      return false;
    }
  }
  if (!live_token(&token)) return false;
  *out = candidate;
  return true;
}

bool orca_mac_peer_observation_equal(const OrcaMacPeerObservation *left,
                                      const OrcaMacPeerObservation *right) {
  if (!left || !right || left->count == 0 || left->count != right->count ||
      left->count > ORCA_MAC_PEER_MAX_ANCESTORS) {
    return false;
  }
  for (size_t i = 0; i < left->count; i++) {
    if (!same_process(left->chain[i], right->chain[i])) return false;
  }
  return true;
}
