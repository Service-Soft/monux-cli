# Databases

A database is a service of the Docker Compose files, Postgres or MariaDB, that one or more projects of the workspace
share. Each project has a database and a user of its own in it, which `mx up` creates before the projects start, with
the credentials from `.env`. [Valkey](#using-valkey), a store of keys and values, is a database service as well, which
the projects share without a database of their own.

## Adding a database

`mx add` adds a database service with the first api, Wordpress or Nextcloud that needs one, or adds a database to an
existing service. See [Choosing the database](./projects.md#choosing-the-database).

| Type | Image | Port in `dev` |
|---|---|---|
| Postgres | `postgres:16` | 5432 |
| MariaDB | `mariadb:11` | 3306 |
| Valkey | `valkey/valkey:8` | 6379 |

A database service named `db` with the database `api` of the shop adds these values to `.env`:

| Value | What it is |
|---|---|
| `db_db_root_password` | The password of the superuser of the service |
| `db_api_database` | The name of the database of the project |
| `db_api_db_user` | The user of the project, `api_user` |
| `db_api_db_password` | The password of that user |

`db_db_host` is calculated: `localhost` in `dev`, where the project runs on your machine, and the name of the service
in the other environments.

## Initializing the databases of a service

The official images of Postgres and MariaDB create one database and one user from their variables. A service that
several projects share needs one of each per project, so every database is described in a file of its own:

| File | What it is |
|---|---|
| `databases/<service>/<number>.json` | One database of the service and its user, by the names of their values in `.env`. Committed |
| `databases/<service>/init/<number>.sql` | The script that creates that database and user. Written by `mx prepare`, excluded from git |

`databases/db/0.json` of the shop:

```json
{
    "type": "postgres",
    "nameEnvVariable": "db_api_database",
    "userEnvVariable": "db_api_db_user",
    "passwordEnvVariable": "db_api_db_password"
}
```

To give a project that `mx add` did not generate a database in an existing service, add its values to
`global-environment.model.ts` and `.env`, then add a file like the one above, and run `mx prepare`.

> [!NOTE]
> The service runs the scripts in `init/` itself only when its volume is empty, on its first start. `mx up` runs them
> in every database service on every start as well, before the projects start, so a database added to a service that
> started before is created too. Each creates only the database and the user that are missing: a password changed in
> `.env` afterwards is not changed in the database.

## Using Valkey

[Valkey](https://valkey.io) is a store of keys and values that keeps them in memory, compatible with Redis. `mx add`
adds a Valkey service with the first project that needs one, [Nextcloud](./project-types/nextcloud.md), and every
later project uses that service:

| Prompt | What it is |
|---|---|
| `Valkey compose service name` | The name of the new Valkey service, such as `valkey`. Only in a workspace without one. `valkey` by default |
| `Valkey compose service` | The Valkey service to use, in a workspace with several. The first one by default |

Valkey has no databases and users per project. Every project connects with the password of the service and keeps its
keys under a prefix of its own, such as the `keyPrefix` of a data source of zibri. A Valkey service named `valkey` adds
this value to `.env`:

| Value | What it is |
|---|---|
| `valkey_valkey_password` | The password every project connects with |

`valkey_valkey_host` is calculated: `localhost` in `dev` and the name of the service in the other environments. The
port is 6379. Valkey writes every change to a file in the volume `<service>-data` as well, so a restart keeps its data.

A zibri api uses the service as a [Valkey data source](https://github.com/Service-Soft/zibri/blob/release/packages/zibri/docs/data/data-source.md#using-valkey):

1. Declare `valkey_valkey_host` and `valkey_valkey_password` in the `defineVariables` of
   `apps/api/src/environment/environment.model.ts`, see [Reading values in a project](./environment.md#reading-values-in-a-project).
2. Hand them to the api in `apps/api/src/env.ts`, with a property in `Env` and its value in `env`:

   ```ts
   // apps/api/src/env.ts
   export type Env = {
       // the values the api has already
       readonly valKey: {
           readonly host: string,
           readonly password: string
       }
   };

   export const env: Env = {
       // the values the api has already
       valKey: {
           host: environment.valkey_valkey_host,
           password: environment.valkey_valkey_password
       }
   };
   ```

3. Connect the data source with them. The connection is not encrypted, as the service is reached inside the network of
   Docker Compose or on your machine:

   ```ts
   // apps/api/src/data-sources/cache-db/cache-db.data-source.ts
   import { BaseEntity, DataSource, Newable, RepositoryClass, ValKeyDataSource, ValKeyOptions } from 'zibri';

   import { env } from '../../env';

   @DataSource()
   export class CacheDbDataSource extends ValKeyDataSource {
       options: ValKeyOptions = {
           host: env.valKey.host,
           credentials: { password: env.valKey.password },
           useTLS: false,
           // your own prefix
           keyPrefix: 'api'
       };

       entities: Newable<BaseEntity>[] = [];
       repositories: RepositoryClass[] = [];
   }
   ```

4. Run `mx prepare`.

## Looking into a database during development

`dev.docker-compose.yaml` has [adminer](https://www.adminer.org), a web interface for databases, on
`http://localhost:8080`. Log in with the name of the service as the server, such as `db`, and the user and password
of a project from `.env`.

## See also

- [Choosing the database](./projects.md#choosing-the-database) — the prompts of `mx add`
- [Environment variables](./environment.md) — where the credentials are
- [Running in development](./running.md#running-in-development) — the databases on your machine
