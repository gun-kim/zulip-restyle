#!/bin/bash
# Test-only tweaks for this sandbox: open files are capped at 20000 (below
# Zulip's minfds) and there is no IPv6.
sed -i 's/^minfds=.*/minfds=10000/' /etc/supervisor/supervisord.conf
sed -i '/listen \[::\]/d' /etc/nginx/sites-available/*
