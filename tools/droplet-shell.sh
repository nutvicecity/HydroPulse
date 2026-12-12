#!/bin/bash
# TKT Water Smart System - forced command for the PHONE deploy key (installed as /usr/local/bin/tkt-shell by tools/deploy-droplet.ps1).
# authorized_keys line for the phone key:   command="/usr/local/bin/tkt-shell",restrict ssh-ed25519 AAAA... tkt-phone
# The key can ONLY run the commands below - no shell, no file access, no port forwarding. ASCII only on purpose.
set -u
read -r -a ARGS <<< "${SSH_ORIGINAL_COMMAND:-}"
CMD="${ARGS[0]:-help}"
case "$CMD" in
  deploy)
    BR="${ARGS[1]:-}"
    if [ -n "$BR" ] && ! [[ "$BR" =~ ^[A-Za-z0-9._/-]{1,80}$ ]]; then echo "bad branch name"; exit 2; fi
    exec /usr/local/bin/tkt-deploy deploy $BR ;;
  status)   exec /usr/local/bin/tkt-deploy status ;;
  rollback) exec /usr/local/bin/tkt-deploy rollback ;;
  logs)     exec /usr/local/bin/tkt-deploy logs ;;
  *)
    echo "allowed commands:"
    echo "  deploy [branch]   pull the branch from GitHub, build, switch, health-check (rolls back by itself on failure)"
    echo "  status            running version and health"
    echo "  rollback          put the previous version back"
    echo "  logs              last service log lines"
    exit 0 ;;
esac
