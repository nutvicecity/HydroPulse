#!/bin/bash
# TKT Water Smart System - pull-based deploy that runs ON the test cloud server (installed as /usr/local/bin/tkt-deploy by tools/deploy-droplet.ps1).
# The server fetches the code from GitHub itself, so a deploy can be started from anywhere with an SSH key (for example a phone):
#
#   tkt-deploy init               one time: create the read-only GitHub deploy key + clone settings, print the public key to add on GitHub
#   tkt-deploy [deploy] [branch]  fetch <branch> (default: BRANCH in /etc/tkt-deploy.conf), build, swap, restart, health-check, roll back on failure
#   tkt-deploy status             running commit, service state, health
#   tkt-deploy rollback           put the previous version back
#   tkt-deploy logs               last service log lines
#
# Never touched: /var/lib/tkt (accounts, readings, register, pipe lines). The register is copied into the new tree from /var/lib/tkt.
# ASCII only on purpose.
set -euo pipefail

REPO="git@github.com:nutvicecity/tkt-water-smart-system.git"
SRC=/opt/tkt/src; APP=/opt/tkt/app; NEW=/opt/tkt/app.new; OLD=/opt/tkt/app.old
KEY=/root/.ssh/tkt_github_deploy
CONF=/etc/tkt-deploy.conf
export GIT_SSH_COMMAND="ssh -i $KEY -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -o BatchMode=yes"
export GIT_TERMINAL_PROMPT=0
FILES="web tools/local-server.mjs tools/auth.mjs tools/central-auth.mjs tools/appstore.mjs tools/collect.mjs tools/members.mjs tools/package.json tools/package-lock.json tools/build-app.mjs tools/droplet-deploy.sh tools/droplet-shell.sh"

default_branch() { [ -f "$CONF" ] && . "$CONF"; echo "${BRANCH:-gis-map-layers}"; }
health() { curl -fsS http://127.0.0.1:8787/api/health >/dev/null 2>&1; }
wait_healthy() { for i in $(seq 1 25); do health && return 0; sleep 1; done; return 1; }

cmd_init() {
  mkdir -p /root/.ssh /opt/tkt; chmod 700 /root/.ssh
  if [ ! -f "$KEY" ]; then ssh-keygen -q -t ed25519 -N "" -C "tkt-droplet-github-deploy" -f "$KEY"; echo "created a new deploy key"; fi
  [ -f "$CONF" ] || echo "BRANCH=gis-map-layers" > "$CONF"
  echo
  echo "== PUBLIC KEY (add it on GitHub: repository > Settings > Deploy keys > Add deploy key, leave 'Allow write access' OFF) =="
  cat "$KEY.pub"
  echo
  if git ls-remote "$REPO" HEAD >/dev/null 2>&1; then
    echo "GitHub access: OK"
    [ -d "$SRC/.git" ] || { mkdir -p "$SRC"; git -C "$SRC" init -q; git -C "$SRC" remote add origin "$REPO"; }
    echo "ready: run  tkt-deploy"
  else
    echo "GitHub access: NOT YET (the key above is not on GitHub yet) - add it, then run  tkt-deploy init  again"
  fi
}

cmd_deploy() {
  local branch="${1:-$(default_branch)}"
  [[ "$branch" =~ ^[A-Za-z0-9._/-]{1,80}$ ]] || { echo "bad branch name"; exit 2; }
  exec 9>/var/lock/tkt-deploy.lock
  flock -n 9 || { echo "another deploy is running"; exit 1; }
  [ -d "$SRC/.git" ] || { echo "not set up yet: run  tkt-deploy init  (one time, as root)"; exit 1; }

  echo "== fetching origin/$branch"
  git -C "$SRC" fetch --depth 1 -q origin "$branch"
  local commit subject
  commit=$(git -C "$SRC" rev-parse FETCH_HEAD); subject=$(git -C "$SRC" log -1 --format=%s FETCH_HEAD | cut -c1-100)
  echo "commit ${commit:0:8}  $subject"

  rm -rf "$NEW"; mkdir -p "$NEW"
  # shellcheck disable=SC2086
  git -C "$SRC" archive FETCH_HEAD $FILES | tar -x -C "$NEW"

  # the register of this server (real or sample) comes from /var/lib/tkt, never from git
  if [ -f /var/lib/tkt/customers.register.js ]; then cp /var/lib/tkt/customers.register.js "$NEW/web/js/customers.js"
  elif [ -f /var/lib/tkt/customers.sample.js ]; then cp /var/lib/tkt/customers.sample.js "$NEW/web/js/customers.js"
  else echo "no register file in /var/lib/tkt - aborting"; rm -rf "$NEW"; exit 1; fi

  echo "== checking the new code (nothing is switched yet)"
  for f in tools/local-server.mjs tools/auth.mjs tools/central-auth.mjs tools/appstore.mjs tools/collect.mjs tools/members.mjs; do node --check "$NEW/$f" || { echo "syntax error in $f - aborting, running version untouched"; rm -rf "$NEW"; exit 1; }; done
  # citizen web app (built from web/ without the register)
  ( cd "$NEW" && node tools/build-app.mjs user --no-config >/dev/null ) || { echo "build of the citizen app failed - aborting"; rm -rf "$NEW"; exit 1; }
  [ "$(find "$NEW/dist/user" -type f | wc -l)" -ge 10 ] || { echo "dist/user looks empty - aborting"; rm -rf "$NEW"; exit 1; }
  if find "$NEW/dist/user" -name 'customers.js' | grep -q .; then echo "the citizen app contains a register - aborting"; rm -rf "$NEW"; exit 1; fi

  if [ -f "$NEW/tools/package.json" ]; then
    if [ -d "$APP/tools/node_modules" ] && cmp -s "$APP/tools/package-lock.json" "$NEW/tools/package-lock.json"; then
      cp -a "$APP/tools/node_modules" "$NEW/tools/node_modules"
    else
      local nodebin; nodebin="$(dirname "$(readlink -f /usr/local/bin/node)")"
      ( cd "$NEW/tools" && PATH="$nodebin:$PATH" npm ci --omit=dev --no-audit --no-fund >/tmp/tkt-npm.log 2>&1 ) || echo "WARNING: npm ci failed - AI meter reading is off (see /tmp/tkt-npm.log)"
    fi
  fi
  if ! grep -q '^EnvironmentFile=' /etc/systemd/system/tkt.service; then
    sed -i 's|^Environment=TKT_DATA_DIR=.*|&\nEnvironmentFile=-/etc/tkt.env|' /etc/systemd/system/tkt.service; systemctl daemon-reload
  fi
  install -m 0755 -o root -g root "$NEW/tools/droplet-deploy.sh" /usr/local/bin/tkt-deploy
  install -m 0755 -o root -g root "$NEW/tools/droplet-shell.sh" /usr/local/bin/tkt-shell
  echo "$commit $subject (deployed from GitHub $branch at $(date -u +%FT%TZ))" > "$NEW/VERSION"

  chown -R root:root "$NEW"; chmod -R a+rX,go-w "$NEW"
  echo "== switching"
  if [ -d "$APP" ]; then rm -rf "$OLD"; mv "$APP" "$OLD"; fi
  mv "$NEW" "$APP"
  systemctl restart tkt
  if wait_healthy; then
    echo "DEPLOY OK  ${commit:0:8}  $subject"
    echo "(everyone has to log in again after a restart)"
  else
    echo "DEPLOY FAILED - the new version did not start. Last log lines:"
    journalctl -u tkt -n 12 --no-pager || true
    if [ -d "$OLD" ]; then rm -rf "$APP"; mv "$OLD" "$APP"; systemctl restart tkt; wait_healthy && echo "rolled back to the previous version (healthy)" || echo "ROLLBACK ALSO UNHEALTHY - needs a person"; fi
    exit 2
  fi
}

cmd_status() {
  echo "running: $(cat "$APP/VERSION" 2>/dev/null || echo unknown)"
  echo "service: $(systemctl is-active tkt)   health: $(health && echo ok || echo FAILING)"
  echo "register: $(grep -c '\"memberCode\"' "$APP/web/js/customers.js" 2>/dev/null || echo ?) members in web/js/customers.js"
  echo "previous: $( [ -d "$OLD" ] && cat "$OLD/VERSION" 2>/dev/null || echo none)"
  echo "default branch: $(default_branch)"
}

cmd_rollback() {
  [ -d "$OLD" ] || { echo "no previous version to roll back to"; exit 1; }
  exec 9>/var/lock/tkt-deploy.lock; flock -n 9 || { echo "another deploy is running"; exit 1; }
  rm -rf "$APP.bad"; mv "$APP" "$APP.bad"; mv "$OLD" "$APP"
  systemctl restart tkt
  if wait_healthy; then echo "rolled back to: $(cat "$APP/VERSION" 2>/dev/null || echo previous)"; else echo "WARNING: not healthy after rollback"; exit 2; fi
}

case "${1:-deploy}" in
  init) cmd_init ;;
  deploy) shift || true; cmd_deploy "${1:-}" ;;
  status) cmd_status ;;
  rollback) cmd_rollback ;;
  logs) journalctl -u tkt -n 40 --no-pager ;;
  *) cmd_deploy "$1" ;;   # "tkt-deploy some-branch" works too
esac
