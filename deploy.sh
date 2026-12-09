#!/usr/bin/env bash
# Deploy the latest `main` on this host.
#
# Run by CI over SSH (the CI key is locked to this script in
# ~/.ssh/authorized_keys), or by hand. Safe to re-run.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"

# Don't block on failed backups to avoid blocking fixes on crash loops
./backup.sh pre-deploy || echo "WARNING: pre-deploy backup failed; deploying anyway."

git pull --ff-only origin main
# --wait: fail the deploy (and the CI job) if a service doesn't become healthy
# or running within the timeout. The containers are left as they are, so check
# `docker compose ps` and `docker compose logs <service>` on this host.
if ! docker compose up -d --build --remove-orphans --wait --wait-timeout 180; then
  docker compose ps
  echo "ERROR: a service did not become healthy; see docker compose logs on the host." >&2
  exit 1
fi
docker image prune -f >/dev/null
docker compose ps
