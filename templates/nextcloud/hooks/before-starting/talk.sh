#!/bin/sh
# Installs Talk on the first start of Nextcloud, and registers the high-performance backend of Talk in it on every
# start: its TURN, STUN and signaling server, from the environment of the service. A value changed in .env applies with
# the next start.
#
# It changes only what it registered itself: the TURN server on the host of the backend or with its secret, which it
# registered on another host before, the STUN server on the same host, and the signaling servers. Talk has one secret
# for all signaling servers, so the backend is the only one. TURN and STUN servers added in Nextcloud stay.
set -eu

occ() {
    php /var/www/html/occ "$@"
}

# runs the PHP code given second on the JSON given first, decoded into $json
read_json() {
    printf '%s' "$1" | php -r '$json = json_decode(stream_get_contents(STDIN), true) ?: [];'"$2"
}

# on the first start only, so that Talk stays disabled once an administrator disables it
if [ -z "$(occ config:app:get spreed enabled || true)" ]; then
    # downloads Talk from the app store of Nextcloud, as the image does not have it
    occ app:enable spreed || echo 'Could not install Talk, see above. Nextcloud starts without it, and tries again on its next start'
fi
enabled="$(occ config:app:get spreed enabled || true)"
if [ -z "$enabled" ] || [ "$enabled" = 'no' ]; then
    echo 'Talk is not enabled, so its servers are left as they are'
    exit 0
fi

# in dev and local, which have no backend, Talk connects the participants of a call directly
if [ -z "${TALK_SIGNALING_SERVER:-}" ]; then
    echo 'No high-performance backend of Talk in the environment, so the servers of Talk are left as they are'
    exit 0
fi
: "${TALK_SIGNALING_SECRET:?}" "${TALK_TURN_SERVER:?}" "${TALK_TURN_SECRET:?}"

# whether the TURN server $s is the one of the environment, in PHP
is_current_turn_server='($s["schemes"] ?? null) === "turn" && ($s["server"] ?? null) === getenv("TALK_TURN_SERVER")
    && ($s["protocols"] ?? null) === "udp,tcp" && ($s["secret"] ?? null) === getenv("TALK_TURN_SECRET")'
turn_servers="$(occ talk:turn:list --output=json)"
# the TURN servers registered before that differ from the one of the environment, as "<schemes> <server> <protocols>"
stale_turn_servers="$(read_json "$turn_servers" '
    foreach ($json as $s) {
        $owned = ($s["server"] ?? null) === getenv("TALK_TURN_SERVER") || ($s["secret"] ?? null) === getenv("TALK_TURN_SECRET");
        if ($owned && !('"$is_current_turn_server"')) {
            echo $s["schemes"], " ", $s["server"], " ", $s["protocols"], "\n";
        }
    }')"
printf '%s\n' "$stale_turn_servers" | while read -r schemes server protocols; do
    [ -z "$server" ] || occ talk:turn:delete "$schemes" "$server" "$protocols"
done
if ! read_json "$turn_servers" 'foreach ($json as $s) { if ('"$is_current_turn_server"') { exit(0); } } exit(1);'; then
    occ talk:turn:add turn "$TALK_TURN_SERVER" udp,tcp --secret="$TALK_TURN_SECRET"
fi

# the TURN server answers STUN on its host. Added before the stale ones are deleted, as Talk adds a STUN server of
# Nextcloud when the last one is deleted
stun_servers="$(occ talk:stun:list --output=json)"
if ! read_json "$stun_servers" 'exit(in_array(getenv("TALK_TURN_SERVER"), $json, true) ? 0 : 1);'; then
    occ talk:stun:add "$TALK_TURN_SERVER"
fi
printf '%s\n' "$stale_turn_servers" | while read -r schemes server protocols; do
    if [ -n "$server" ] && [ "$server" != "$TALK_TURN_SERVER" ]; then
        occ talk:stun:delete "$server"
    fi
done

signaling="$(occ talk:signaling:list --output=json)"
if ! read_json "$signaling" '
    $servers = $json["servers"] ?? [];
    exit(count($servers) === 1 && ($servers[0]["server"] ?? null) === getenv("TALK_SIGNALING_SERVER")
        && !empty($servers[0]["verify"]) && ($json["secret"] ?? null) === getenv("TALK_SIGNALING_SECRET") ? 0 : 1);'; then
    read_json "$signaling" 'foreach ($json["servers"] ?? [] as $s) { echo $s["server"], "\n"; }' | while read -r server; do
        occ talk:signaling:delete "$server"
    done
    # --verify checks the certificate of the signaling server whenever Talk reaches it, not now
    occ talk:signaling:add "$TALK_SIGNALING_SERVER" "$TALK_SIGNALING_SECRET" --verify
fi
