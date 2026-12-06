# Goals of Nextcloud

A Nextcloud project is the files, calendars, contacts and chat of a workspace, run with the official Nextcloud image.
It is measured against the goals below, together with [the goals of Monux](../../../../GOALS.md).

# The goals

**It is part of the workspace.** Nextcloud, its background jobs, its database, its Valkey and the high-performance
backend of Talk are services of the Docker Compose files, the database is initialized by `mx prepare`, and the credentials come from
the environment of the workspace. It runs behind traefik like every other service, in every environment, and
calendars and contacts find it there. The backend of Talk runs on stage and in production, where Nextcloud is reached
with HTTPS.

**Its own login protects it on stage.** Unlike the websites and apps, Nextcloud has no basic auth in front of it on
stage: it asks for a login of its own, and its apps and the signaling server of Talk need to reach it, which they could
not through basic auth.

**Content survives.** The files, the configuration and the apps of Nextcloud are kept in a volume, and everything
else in its database, so restarting, rebuilding or updating the image loses nothing.

**It is Nextcloud as Nextcloud ships it.** Monux configures the containers, not Nextcloud itself: its apps, their
settings and its users are set up in Nextcloud, and a developer who knows Nextcloud finds nothing unfamiliar. The one
exception is Talk, whose backend is a service of the workspace: the image of Nextcloud is the official one with a hook
of the image in `apps/<name>`, which installs Talk on the first start and registers the backend in it on every start,
before Nextcloud answers. It changes only what it registered itself, and Talk stays disabled once an administrator
disables it.

# How it is held

- **In the workspace**: the tests start Nextcloud with `mx up` in the dev environment, and its status page answers that
  it is installed. Behind traefik, `/.well-known/caldav` and `/.well-known/carddav` redirect to its DAV endpoint.
- **Content**: the tests upload a file, restart the services, and the file is still there.
- **Stage**: the tests check that the stage compose file routes to Nextcloud without basic auth and has the backend of
  Talk, and that dev and local do not have it.
- **Talk**: the tests check that Nextcloud and its background jobs are built from `apps/<name>` with the hook, and that
  on stage and in production Nextcloud waits for the backend to be healthy and has the values the hook registers,
  while dev and local have neither. Started in development, Nextcloud has Talk enabled and no signaling server
  registered. That the hook registers the backend in a running Talk is not tested, as the backend runs only with
  HTTPS.
