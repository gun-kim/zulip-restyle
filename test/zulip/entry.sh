#!/bin/bash
sed 's|^\(\s*\)exec supervisord|\1/wrap/fix.sh; exec supervisord|' /sbin/entrypoint.sh > /tmp/entrypoint.sh
chmod +x /tmp/entrypoint.sh
exec /tmp/entrypoint.sh "$@"
