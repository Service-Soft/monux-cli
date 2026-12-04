# The official image of Nextcloud with the hooks of this folder, which the image runs as the user of Nextcloud: the ones
# in hooks/before-starting on every start, before Apache answers. See
# https://github.com/nextcloud/docker#auto-configuration-via-hook-folders
#
# Pinned to a major version of Nextcloud, whose fixes "mx up" pulls. Nextcloud upgrades one major version at a time:
# raise it by one, run "mx up" and wait until Nextcloud answers before you raise it again
FROM nextcloud:35-apache

# executable, as the image runs only executable hooks, also from a checkout that lost the flag
COPY --chmod=755 hooks/ /docker-entrypoint-hooks.d/
