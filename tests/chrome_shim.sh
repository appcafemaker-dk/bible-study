#!/bin/sh
exec node "$(dirname "$0")/chrome_shim.js" "$@"
