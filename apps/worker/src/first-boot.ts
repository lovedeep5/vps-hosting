// What a new server runs on its first boot: swap, container log limits, Docker and our agent. Safe to run twice.
// Anything on the server can read this script from the provider's metadata address, the customer's app included, so
// the only secret in it is the registration token, which stops working at the agent's first check-in.

/** `apiUrl` is where this server reaches the control plane. */
export function firstBoot(apiUrl: string, registrationToken: string) {
  // both end up inside a shell script
  if (!/^https?:\/\/[A-Za-z0-9.:\/-]+$/.test(apiUrl)) throw new Error("AGENT_API_URL is not a plain web address.");
  if (!/^[A-Za-z0-9_-]+$/.test(registrationToken)) throw new Error("Bad registration token.");
  const api = apiUrl.replace(/\/+$/, "");
  return `#!/bin/bash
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

# the agent
curl -fsSL --retry 20 --retry-delay 6 --retry-all-errors -o /usr/local/bin/vps-agent.new ${api}/agent/binary
chmod 755 /usr/local/bin/vps-agent.new
mv /usr/local/bin/vps-agent.new /usr/local/bin/vps-agent
mkdir -p /etc/vps-agent
set +x # keep the token out of the log
(umask 077 && printf 'API_URL=%s\\nREGISTRATION_TOKEN=%s\\n' '${api}' '${registrationToken}' > /etc/vps-agent/env)
set -x
cat > /etc/systemd/system/vps-agent.service <<'UNIT'
[Unit]
Description=Hosting agent
After=network-online.target docker.service
Wants=network-online.target

[Service]
EnvironmentFile=/etc/vps-agent/env
ExecStart=/usr/local/bin/vps-agent
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now vps-agent
touch /var/lib/vps-setup-done
`;
}
