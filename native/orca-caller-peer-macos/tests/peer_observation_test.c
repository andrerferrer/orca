#include "../peer_observation.h"

#include <libproc.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/proc_info.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <sys/wait.h>
#include <unistd.h>

static bool process_identity(pid_t pid, OrcaMacProcessIdentity *out) {
  struct proc_bsdinfo info = {0};
  if (proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &info, sizeof(info)) != sizeof(info)) return false;
  *out = (OrcaMacProcessIdentity){pid, (int32_t)info.pbi_ppid, info.pbi_start_tvsec,
                                   info.pbi_start_tvusec};
  return true;
}

static void client(const char *path) {
  int fd = socket(AF_UNIX, SOCK_STREAM, 0);
  struct sockaddr_un address = {0};
  address.sun_family = AF_UNIX;
  strncpy(address.sun_path, path, sizeof(address.sun_path) - 1);
  if (fd < 0 || connect(fd, (struct sockaddr *)&address, sizeof(address)) != 0) _exit(11);
  char byte = 'x';
  if (write(fd, &byte, 1) != 1 || read(fd, &byte, 1) != 1 || read(fd, &byte, 1) != 1) _exit(12);
  close(fd);
  _exit(0);
}

int main(void) {
  char directory[] = "/tmp/orca-mac-peer-XXXXXX";
  if (!mkdtemp(directory)) return 20;
  char path[sizeof(((struct sockaddr_un *)0)->sun_path)];
  if (snprintf(path, sizeof(path), "%s/peer.sock", directory) >= (int)sizeof(path)) return 21;
  int server = socket(AF_UNIX, SOCK_STREAM, 0);
  struct sockaddr_un address = {0};
  address.sun_family = AF_UNIX;
  strncpy(address.sun_path, path, sizeof(address.sun_path) - 1);
  if (server < 0 || bind(server, (struct sockaddr *)&address, sizeof(address)) != 0 ||
      chmod(path, 0600) != 0 || listen(server, 1) != 0) return 22;
  pid_t agent = fork();
  if (agent < 0) return 23;
  if (agent == 0) {
    pid_t tool = fork();
    if (tool < 0) _exit(24);
    if (tool == 0) client(path);
    int status = 0;
    waitpid(tool, &status, 0);
    _exit(WIFEXITED(status) ? WEXITSTATUS(status) : 25);
  }
  OrcaMacProcessIdentity root = {0};
  bool root_recorded = process_identity(agent, &root);
  int accepted = accept(server, NULL, NULL);
  char byte = 0;
  if (accepted < 0 || read(accepted, &byte, 1) != 1) return 26;
  OrcaMacPeerObservation first = {0}, second = {0};
  bool positive = root_recorded && orca_mac_peer_observe(accepted, root, &first);
  OrcaMacProcessIdentity stale_root = root;
  stale_root.start_microseconds++;
  bool stale_unavailable = !orca_mac_peer_observe(accepted, stale_root, &second);
  bool missing_unavailable = !orca_mac_peer_observe(accepted, (OrcaMacProcessIdentity){0}, &second);
  if (write(accepted, &byte, 1) != 1) return 27;
  bool rechecked = orca_mac_peer_observe(accepted, root, &second) &&
                   orca_mac_peer_observation_equal(&first, &second);
  if (write(accepted, &byte, 1) != 1) return 28;
  int agent_status = 0;
  waitpid(agent, &agent_status, 0);
  bool exited_unavailable = !orca_mac_peer_observe(accepted, root, &second);
  close(accepted);
  close(server);
  unlink(path);
  rmdir(directory);
  if (!positive) {
    fputs("expected host-owned direct child to be observable, got unavailable\n", stderr);
    return 1;
  }
  if (!stale_unavailable || !missing_unavailable || !rechecked || !exited_unavailable ||
      !WIFEXITED(agent_status) || WEXITSTATUS(agent_status) != 0) {
    fputs("expected stale, missing, changed or exited peer to be unavailable\n", stderr);
    return 2;
  }
  puts("host_owned_child=1 stale_root_unavailable=1 missing_root_unavailable=1 same_fd_recheck=1 exited_peer_unavailable=1");
  return 0;
}
