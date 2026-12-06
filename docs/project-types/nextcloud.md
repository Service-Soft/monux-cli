# Nextcloud

A Nextcloud project is the files, calendars, contacts and chat of a workspace, run with the
[official Nextcloud image](https://hub.docker.com/_/nextcloud). It is a service of the Docker Compose files with a
Postgres or MariaDB database, Valkey for its file locking and cache, its background jobs and, on stage and in
production, the high-performance backend of Talk for its calls. Nextcloud itself is as Nextcloud ships it, with Talk
installed and its backend registered in it when Nextcloud starts: the other apps, their settings and its users are set
up in Nextcloud.

## Adding Nextcloud

Run [`mx add`](../projects.md#adding-a-project-with-mx-add) and choose the type `nextcloud`.

| Prompt | What it is |
|---|---|
| `Sub domain` | The sub domain Nextcloud is reached under, such as `cloud`. The root domain and `www` when left empty |
| `Sub domain of the signaling server of Talk` | The sub domain the [signaling server of Talk](#setting-up-talk) is reached under on stage and in production. `signaling` by default |

[The database prompts](../projects.md#choosing-the-database) follow, then [the Valkey prompt](../databases.md#using-valkey)
in a workspace with no Valkey service or with several.

A Nextcloud named `cloud` gets the folder `apps/cloud`, which its image is built from:

| File | What it is |
|---|---|
| `apps/cloud/Dockerfile` | The image of Nextcloud: the official `nextcloud:35-apache`, with the hooks of the folder |
| `apps/cloud/hooks/before-starting/talk.sh` | Installs Talk and registers its backend in it, see [Setting up Talk](#setting-up-talk) |

The image runs each script in `hooks/before-starting` on every start of Nextcloud, before it answers, as its user
`www-data`. A script of your own goes there as well, such as one that sets a value with [`occ`](#running-occ). The
folders `pre-installation`, `post-installation`, `pre-upgrade` and `post-upgrade` run at those moments, see
[the hooks of the image](https://github.com/nextcloud/docker#auto-configuration-via-hook-folders).

It adds these services:

| Service | What it is | Compose files |
|---|---|---|
| `cloud` | Nextcloud, built from `apps/cloud`. Its code, configuration, apps and files are in the volume `cloud-data` | Every compose file, in `dev` on port 8081 |
| `cloud-cron` | The background jobs of Nextcloud, every five minutes, with the same image and volume | Every compose file |
| `cloud-talk` | The high-performance backend of Talk, with the image `ghcr.io/nextcloud-releases/aio-talk:20261119_161514`, see [Setting up Talk](#setting-up-talk) | `stage.docker-compose.yaml` and `docker-compose.yaml` |
| `valkey` | The [Valkey](../databases.md#using-valkey) Nextcloud locks files and caches with. The one of the workspace, when it has one | Every compose file |

On stage, no [basic auth](../deploying.md#protecting-stage-with-basic-auth) is in front of Nextcloud, unlike the
websites and apps. Nextcloud asks for a login of its own, and its apps and the signaling server of Talk need to reach
it.

It adds these values, next to the ones of [its database](../databases.md#adding-a-database):

| Value | File | What it is |
|---|---|---|
| `cloud_admin_user` | `.env` | The administrator Nextcloud creates when it installs, `admin` |
| `cloud_admin_password` | `.env` | The password of the administrator |
| `cloud_turn_secret` | `.env` | The secret the TURN server and Talk share |
| `cloud_signaling_secret` | `.env` | The secret the signaling server and Talk share |
| `cloud_signaling_internal_secret` | `.env` | The secret other servers of Talk, such as a recording server, connect to the signaling server with |
| `cloud_trusted_proxies` | `.env.public` | The addresses whose forwarded headers Nextcloud believes: the private networks Docker gives traefik its address from |
| `cloud_sub_domain` | `.env.public` | The sub domain |
| `cloud_talk_sub_domain` | `.env.public` | The sub domain of the signaling server |
| `cloud_port` | `.env.public` | The port in `dev`, 8081 |

> [!NOTE]
> Nextcloud takes the administrator and its trusted domains, the domains it answers, once: when it installs itself on
> its first start. Change them afterwards in Nextcloud, such as with `occ config:system:set trusted_domains`. In `dev`
> and `local` it trusts `localhost`, its sub domain of `localhost` and the name of its service, such as `cloud`, which
> the containers of `local`, like a zibri api, reach it by.

## Running Nextcloud in development

Start it with `mx up` and the environment `dev`. It installs itself on its first start, which takes a minute or two,
and is reached on `http://localhost:8081`. Log in with `cloud_admin_user` and `cloud_admin_password` from `.env`.

With the environment `local`, it is reached on `http://cloud.localhost`. Both environments keep Nextcloud in the same
volume, so it answers the domains of both.

## Running occ

`occ` is the command line of Nextcloud. It runs in the container of Nextcloud, as its user `www-data`. The commands on
this page use `compose`, the compose command of production, run in the root of the workspace on the server:

```sh
compose() { docker compose -f docker-compose.yaml -p shop --env-file .env --env-file .env.public "$@"; }
compose exec -u www-data cloud php occ status
```

For another environment, use its compose file, such as `-f dev.docker-compose.yaml`.

## Connecting calendars and contacts

Calendar and contacts apps find Nextcloud by its domain: `https://cloud.example.com/.well-known/caldav` and
`https://cloud.example.com/.well-known/carddav` redirect to its DAV endpoint, `https://cloud.example.com/remote.php/dav`.
Enter the domain and the login of a user in the app.

## Uploading large files

The desktop and mobile apps and the browser upload a large file in chunks. Nextcloud also takes the upload of a form
up to 16 GB, and requests of any size, such as a file a WebDAV client uploads whole. Traefik reads a request for up to
an hour, where it allows a minute by default. That applies to every service of the workspace.

## Setting up Talk

Talk is the chat and the calls of Nextcloud. Nextcloud installs it from its app store on its first start, in every
environment. Once you disable it in Nextcloud, it stays disabled.

On stage and in production, `cloud-talk` is the high-performance backend of Talk, the one Nextcloud All-in-One runs.
It has three parts:

- The signaling server, which connects the browsers and apps of a call. They and Nextcloud reach it through traefik,
  on `https://signaling.example.com`, and on stage on `https://signaling.example-staging.com`.
- Janus, a media server. Each participant sends their streams to it once, and it forwards them to the others.
- A TURN server, which carries the media between the participants and Janus, and answers STUN.

Point a DNS record of the sub domain of the signaling server to the server, like the one of Nextcloud: the one of
production for `signaling.example.com`, the one of stage for `signaling.example-staging.com`.

Nextcloud waits for the backend to report that it is healthy, then registers it in Talk on every start, before it
answers. It takes the backend from these values of the service `cloud` in `docker-compose.yaml`, and in
`stage.docker-compose.yaml` with the domains of stage:

| Value | What Talk gets |
|---|---|
| `TALK_SIGNALING_SERVER`, `TALK_SIGNALING_SECRET` | The signaling server, `https://signaling.example.com`, with `cloud_signaling_secret` of `.env`. Talk checks its certificate, which traefik gets from Let's Encrypt |
| `TALK_TURN_SERVER`, `TALK_TURN_SECRET` | The TURN server, `cloud.example.com:3478` over UDP and TCP, with `cloud_turn_secret` of `.env`. The same host and port is its STUN server |

Nextcloud changes only what it registered itself: the TURN servers on that host or with that secret, their STUN servers, and
the signaling servers. Talk has one secret for all signaling servers, so the backend of the workspace is the only one.
TURN and STUN servers you add in Nextcloud stay. In `dev` and `local`, the service has none of these values, and
nothing is registered.

The Talk section of the administration settings of Nextcloud shows whether it reaches the signaling server. Or list
what is registered with [`occ`](#running-occ):

```sh
compose exec -u www-data cloud php occ talk:signaling:list
compose exec -u www-data cloud php occ talk:turn:list
compose exec -u www-data cloud php occ talk:stun:list
```

To change a secret, such as one that leaked, set a new `cloud_signaling_secret` or `cloud_turn_secret` in the `.env`
of the server, and run `mx up`. It starts the backend and Nextcloud again with the new value, and Nextcloud replaces
the one it registered. `docker compose restart` keeps the old values, as it does not read `.env` again.

> [!NOTE]
> When Talk cannot be installed, such as without a connection to the app store, Nextcloud starts without it and tries
> again on its next start. When registering the backend fails, Nextcloud does not start. `compose logs cloud` shows why
> in both cases.

TURN takes its port on the server itself, not behind traefik: traefik routes HTTP by its domain, while TURN is UDP and
TCP on a port of its own. The media of the calls goes through that port too, so it is the only one to open, in the
firewall of the server and in the one of its provider, on the server of stage as well:

| Port | Protocol | What it is |
|---|---|---|
| 3478 | UDP and TCP | TURN and STUN, which carry the media of the calls |

> [!NOTE]
> The backend of Talk runs on stage and in production only. Its signaling server accepts only a Nextcloud reached with
> HTTPS, which `dev` and `local` are not. There, the browsers of a call send their streams to each other directly.

> [!NOTE]
> The signaling server reaches Nextcloud on `https://cloud.example.com`, and Nextcloud reaches it on
> `https://signaling.example.com`, both through the public address of the server. A server behind a router, such as
> in an office, needs a router that sends such requests back to it (NAT loopback).

> [!NOTE]
> TURN runs without TLS. A client in a network that lets only HTTPS on port 443 through does not reach it.

> [!NOTE]
> With the backend, a call has room for 30 to 50 participants who send video, and for hundreds who only watch, as far
> as the bandwidth of the server allows. The backend limits each video to about 1 Mbit/s and each shared screen to about
> 2 Mbit/s, and Janus sends each stream to every other participant: a call of 10 participants with video takes up to 90 Mbit/s of upload of
> the server. To change the limits, set `TALK_MAX_STREAM_BITRATE` and `TALK_MAX_SCREEN_BITRATE`, in bits per second,
> in the environment of `cloud-talk`. Recording calls and dialing in by phone are not part of the workspace.

## Upgrading Talk

The image of `cloud-talk` has no version tags. It is pinned to a release of Nextcloud All-in-One, named by its date,
and gets no fixes until you raise it. To upgrade, set it to the release tagged `latest` on
[the page of the image](https://github.com/nextcloud-releases/all-in-one/pkgs/container/aio-talk) and run `mx up`.
It keeps no data, so an upgrade loses nothing. Compare its environment with the one of `nextcloud-aio-talk` in
[the compose file of All-in-One](https://github.com/nextcloud/all-in-one/blob/main/manual-install/latest.yml) first,
as a release can need a new value.

## Upgrading Nextcloud

The image is pinned to a major version of Nextcloud, whose fixes `mx up` pulls. Nextcloud upgrades itself when it
starts with a newer image, one major version at a time. To upgrade, raise the version in the `FROM` of
`apps/cloud/Dockerfile` by one, such as to `nextcloud:36-apache`, run `mx up`, and wait until Nextcloud answers again
before you raise it again.

The upgrade disables an app that has no release for the new version yet, Talk as well. Enable it again in the apps
of Nextcloud once it has one.

## Moving an existing installation into the workspace

An existing Nextcloud moves into the workspace with its database, its files and its configuration. It needs to run the
major version of the image or the one before it, such as 34 for `nextcloud:35-apache`. Upgrade it first otherwise.
The steps are for Postgres, the ones for MariaDB follow them.

1. On the old server, put Nextcloud into maintenance mode, so that nothing changes while it moves:

   ```sh
   sudo -u www-data php occ maintenance:mode --on
   ```

2. Dump its database, without the owners and grants of the old server:

   ```sh
   pg_dump --no-owner --no-acl -U nextcloud nextcloud > cloud.sql
   ```

3. Copy the dump, the data folder of Nextcloud and its `config/config.php` to the new server, into
   `/srv/old-cloud/cloud.sql`, `/srv/old-cloud/data` and `/srv/old-cloud/config.php`. The data folder is the
   `datadirectory` of `config.php`.
4. Add Nextcloud to the workspace with `mx add`, with the database type of the old installation, and
   [deploy the workspace](../deploying.md#deploying-the-workspace) to the new server. Wait until
   `compose exec -u www-data cloud php occ status` says `installed: true`. This is a new installation, which the next
   steps replace.
5. Stop Nextcloud and its background jobs:

   ```sh
   compose stop cloud cloud-cron
   ```

6. Replace its database with the dump: remove the database, create it again with its user from the script `mx prepare`
   wrote, and import the dump as that user. `0.sql` is the script of the database described by `databases/db/0.json`:

   ```sh
   compose exec db psql -U postgres -c 'DROP DATABASE cloud'
   compose exec db psql -U postgres -f /docker-entrypoint-initdb.d/0.sql
   compose exec -T db psql -U cloud_user -d cloud --set ON_ERROR_STOP=on < /srv/old-cloud/cloud.sql
   ```

7. Change these values in `/srv/old-cloud/config.php`. Keep every other one, such as `instanceid`, `passwordsalt`,
   `secret` and `version`: the files and the database belong to them.

   | Value | What it becomes |
   |---|---|
   | `dbhost` | `db`, the database service |
   | `dbname` | `db_cloud_database` of `.env` |
   | `dbuser` | `db_cloud_db_user` of `.env` |
   | `dbpassword` | `db_cloud_db_password` of `.env` |
   | `datadirectory` | `/var/www/html/data` |
   | `trusted_domains` | The domain of Nextcloud in the workspace, such as `cloud.example.com` |
   | `apps_paths` | Removed, the image sets it |

8. Copy the files and the configuration into the volume of Nextcloud, owned by its user:

   ```sh
   compose run --rm --no-deps -v /srv/old-cloud:/old:ro --entrypoint sh cloud -c 'rm -rf /var/www/html/data && cp -a /old/data /var/www/html/data && cp /old/config.php /var/www/html/config/config.php && chown -R www-data:www-data /var/www/html/data /var/www/html/config'
   ```

   Apps the old installation got from the app store and the image does not have go into `/var/www/html/custom_apps` the
   same way, or are installed again afterwards.
9. Start the workspace with `mx up`. Let Nextcloud bring the database to its version, end the maintenance mode and
   tell the desktop and mobile apps that the files were moved, so that they compare them with their own:

   ```sh
   compose exec -u www-data cloud php occ upgrade
   compose exec -u www-data cloud php occ maintenance:mode --off
   compose exec -u www-data cloud php occ maintenance:data-fingerprint
   ```

   Then start Nextcloud again, which installs Talk if the old installation did not have it and registers
   [the backend of Talk](#setting-up-talk) in it, in place of the signaling servers of the old installation and of its
   TURN server on the same host:

   ```sh
   compose restart cloud
   ```

10. Point the DNS record of the domain to the new server.

With MariaDB, step 2 and step 6 are:

```sh
mysqldump --single-transaction --default-character-set=utf8mb4 -u nextcloud -p nextcloud > cloud.sql
```

```sh
compose exec db sh -c 'mariadb -uroot -p"$MARIADB_ROOT_PASSWORD" -e "DROP DATABASE cloud"'
compose exec db sh -c 'mariadb -uroot -p"$MARIADB_ROOT_PASSWORD" < /docker-entrypoint-initdb.d/0.sql'
compose exec -T db sh -c 'mariadb -uroot -p"$MARIADB_ROOT_PASSWORD" cloud' < /srv/old-cloud/cloud.sql
```

## What is backed up

> [!WARNING]
> Nothing of Nextcloud is backed up for you. The desktop and mobile apps that sync it hold copies of the files they
> sync. The database is not covered: the users, the shares, the chats of Talk, the boards of Deck and the versions of
> files are only on the server, and so are the files no device syncs. When the server is lost, the files come back from
> the devices, and the rest is set up again by hand. A backup of the database, such as a regular `pg_dump` like the one
> of [Moving an existing installation into the workspace](#moving-an-existing-installation-into-the-workspace), is set
> up by hand as well.

## See also

- [Nextcloud administration manual](https://docs.nextcloud.com/server/latest/admin_manual/) — Nextcloud, its apps and `occ`
- [Nextcloud Talk documentation](https://nextcloud-talk.readthedocs.io/en/latest/) — Talk, its `occ` commands and how far calls scale
- [Databases](../databases.md) — the database and the Valkey of Nextcloud
- [Deploying](../deploying.md) — Nextcloud on a server
