// What a new server runs on its first boot: swap, container log limits and Docker. Safe to run twice. The agent
// (step 3.2) is started from here too.
export const FIRST_BOOT = `#!/bin/bash
set -euxo pipefail
exec >> /var/log/vps-setup.log 2>&1

if [ ! -f /swapfile ]; then
  fallocate -l 1536M /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi
echo 'vm.swappiness=10' > /etc/sysctl.d/99-swap.conf
sysctl --system

mkdir -p /etc/docker
echo '{"log-driver":"json-file","log-opts":{"max-size":"10m","max-file":"3"}}' > /etc/docker/daemon.json

# the system's own updates hold the package lock for a while on a fresh server
for attempt in 1 2 3 4 5; do
  while fuser /var/lib/dpkg/lock-frontend /var/lib/apt/lists/lock >/dev/null 2>&1; do sleep 3; done
  command -v docker >/dev/null && break
  curl -fsSL https://get.docker.com | sh && break
  sleep 15
done
docker compose version
touch /var/lib/vps-setup-done
`;
