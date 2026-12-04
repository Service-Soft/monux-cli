# Changelog

Every release of Monux, newest first: what it adds, changes, fixes and removes, and what an existing workspace has to
change to keep working with it. Versions follow [semantic versioning](https://semver.org): a major version can need
changes to a workspace, and says which.

## 3.1.0 - 2026-12-04

Monux adds Nextcloud as a project type, and workspaces without stage. It generates zibri apis with zibri 3.3, and
Angular projects with the `@service-soft` libraries 22.4. A workspace generated with 3.0 keeps working without
changes. The steps below bring the fixes and additions of this release into it.

### Added

- Nextcloud is a project type. `mx add` with the type `nextcloud` adds Nextcloud, built in `apps/<name>` from its
  official image, `nextcloud:35-apache`, with a hook that installs Talk on the first start and registers the backend of
  Talk in it on every start, from `.env`. It comes with its background jobs, a Postgres or MariaDB database, Valkey for its file locking and
  cache, and the high-performance backend of Talk for its calls: `ghcr.io/nextcloud-releases/aio-talk`, the signaling
  server, TURN server and media server Nextcloud All-in-One runs, with the signaling server on a sub domain of its own,
  `signaling` by default. Nextcloud is a service of every compose file, the backend of Talk of stage and production,
  as it needs a Nextcloud reached with HTTPS. Stage puts no basic auth in front of Nextcloud, which asks for a login of
  its own, so that its apps and the signaling server of Talk reach it there. Behind traefik, `/.well-known/caldav` and
  `/.well-known/carddav` redirect to its DAV endpoint. The traefik of a workspace with Nextcloud reads a request for up to an hour, where it stopped after a
  minute, so that large uploads get through. On stage and in production, Nextcloud starts once the backend of Talk is
  healthy. See [Nextcloud](./docs/project-types/nextcloud.md), also for what is registered in Talk, changing its
  secrets, the port it needs, moving an existing installation into the workspace, and what is not backed up.
- Valkey is a database service. `mx add` adds it with the first project that needs one, Nextcloud, and every later one
  shares it. A zibri api uses it as a Valkey data source with `<service>_valkey_host` and `<service>_valkey_password`,
  see [Using Valkey](./docs/databases.md#using-valkey).

- The texts of a library come translated. `npm run i18n` takes the translation a dependency ships, named by the
  `translations` of its `package.json`, like the German of the `@service-soft` libraries, for the texts the project
  uses, and marks it with `<note from="library">`. It follows the library while the note is there; a translation the
  project changes and removes the note of is the project's from then on.
- A workspace can do without stage. `mx init` asks `Stage environment, on a server of its own`, yes by default, and
  asks for the root domain of stage only with yes. A workspace has stage exactly when `stage.docker-compose.yaml` is at
  its root. Without it, the workspace has no `stage_root_domain`, `basic_auth_user`, `basic_auth_password` and
  `.htpasswd`, `mx add` writes nothing for stage, and `mx up` and `mx prepare` do not offer it. Stage and production
  each start a traefik on the ports 80 and 443, so a workspace that runs on a single server is one without stage.
- The form of a user in the Angular app shows their history on a tab after all others: what was changed, when and by
  whom, which an administrator of the application can undo. It is the field of
  `@service-soft/ngx-change-sets/entity-field`, which the model of any other entity shows the same way, see
  [Adding an entity](./docs/project-types/angular-app.md#adding-an-entity). The users table opens a user by their id,
  as the rows of the list come without their history. Who made a change is named by the name of their user.
- A website and an app switch between a light and a dark look. The navbar has the theme switcher of
  `@service-soft/ui`, with light, dark and the mode of the operating system, and `index.html` applies the choice before
  the page shows.

### Changed

- `mx add zibri` generates the api with zibri 3.3. The api reads its values through `env` in `src/env.ts`, typed and
  filled from the environment of the workspace, such as `env.db.host`, where it read them by name, such as
  `requireEnv('DB_HOST')`. `src/env.ts` has no readers by name.
- The Angular projects use the `@service-soft` libraries 22.4.1, and the contract library of an api uses
  `zibri-contract` 3.3.
- The models of the contract library of a new api are named `XModel`, such as `UserModel` and `TenantModel`, where they
  were named `XData`.

### Fixed

- `mx up` creates a database added to a database service that started before, such as the one of a Nextcloud added
  to the database of an api. The service runs its init scripts only on its first start, with an empty volume, so the
  database and its user were never created, and the project using them failed to start. `mx up` now starts the
  database services first, waits until each answers, and runs every init script in it, each creating only what is
  missing, before it starts the rest. See [Databases](./docs/databases.md).
- The WebDAV connections of a zibri api reach the Nextcloud of the workspace in `dev` and `local`, on localhost and
  over plain http, which zibri refuses by default. `ALLOWS_PRIVATE_NETWORKS` of its `src/env.ts` allows it there and
  nowhere else, see [Reaching a server on the machine](./docs/project-types/zibri.md#reaching-a-server-on-the-machine).
- Nextcloud trusts the name of its service in `dev` and `local`, such as `cloud`, beside `localhost` and its sub domain
  of `localhost`. A container of `local`, like a zibri api, reaches it only by that name, and Nextcloud refused it as
  an untrusted domain.
- `mx add` keeps what was added to the compose files by hand. It wrote them again with only the keys it knows, so a
  `healthcheck`, `deploy`, `ulimits` or `cap_drop` of a service, an extension `x-…` of the file, or the `driver` of a
  volume or network was gone after it, and a `restart` of a service was set back to `unless-stopped`. Their comments
  and anchors are still not kept: an alias like `*logging` is written out as the value it stands for.
- `mx up` brings security fixes. It pulls the images of the services and builds the images of the workspace on the
  latest of their base images before it starts them, where `up --build` alone kept the patch of a tag like
  `traefik:v3.7` or `node:24-slim` it pulled first. When a pull fails, like offline, it warns and starts with the
  images there are.
- The language switcher works with the dev server. It served its one language at the root, while the switcher links
  to `/<language>/…` like the build, so every switch showed the page for unknown urls. The dev server serves a language
  below its subPath now, one dev server per language: the first on the port of the project, each other one on that
  port plus 10000 for each language before it, like 4200 and 14200. `npm start` starts all of them with
  `scripts/start.mjs`, and `npm start -- <code>` only the ones given. Each forwards the paths of the other languages to
  their dev servers (`proxy.<code>.json`), so the switcher works like in production. The api of an app takes the
  requests of these dev servers in development only, as `DEV_SERVER_URLS` of its `cors-origins.ts`.
- `mx add` and `mx prepare` read a `global-environment.model.ts` with comments. A comment with a comma, a colon or a
  quote between the calculated values, or one before a value in the types, was read as a value, and a calculation
  without parameters, like `() => 'Recklinghausen'`, as a string: `mx prepare` failed with
  `calculate is not a function`, and `mx add` wrote the calculations back broken. `mx add` now adds its calculations
  below the ones there are and leaves those, and their comments, as they are.
- The `environment.ts` of a server project, like a zibri api, keeps a value the `.env` does not have yet. `mx add`
  and `mx prepare` left it out, and the api no longer compiled; now it starts and fails naming the value, as for one
  that is empty.
- An Angular project added to a workspace with another one shares its Angular. `mx add` installed the latest patch of
  Angular for the new project, and npm kept the others on theirs and put a second `@angular/core` into the
  `node_modules` of the new project, which its build failed on. `mx add` now updates the `@angular` and
  `@service-soft` packages of the workspace first, within their ranges.
- `mx add` updates the packages with known vulnerabilities, within their ranges, like `cross-spawn` 7.0.6, whose
  command injection on Windows is fixed in 7.1.0: a workspace kept the version of its `package-lock.json` in every
  project it added later. It warns when a high or critical one is left that needs a major version.
- The budget of the initial bundle of a generated app warns from 1MB and fails from 1.5MB, where the app as generated
  was over its 600kB.
- `mx prepare` takes an optional variable of `global-environment.model.ts` that has no line in `.env` or `.env.public`,
  as one without a value, as `mx prepare` validated it already. It failed with `Could not find variable <name>`, so
  every optional variable needed an empty line.
- The login, the password reset and the invitation of a generated app are laid out like its other pages. The pages of
  `@service-soft/ngx-auth` draw only their heading and form, so they started at the edge of the screen: the routes of
  `auth.routes.ts` are now children of an `AuthLayoutComponent`, the section of every page with the form in a column of
  `max-w-md`.

- Workspaces use traefik v3.7. Traefik v3.6 no longer receives security fixes since 2026-08-16, and several
  advisories published after that date are only fixed in v3.7.
- Fonts of a localized website load. `src/fonts.css` points to them with relative urls, and the postbuild keeps the
  urls the build gave them when it generates the stylesheet again; before, every language asked for `/fonts/…`, which
  no folder of a language holds.
- The budget of a website no longer warns about a size no visitor downloads. `ng build` measured the stylesheet before
  the postbuild cut it down to the classes in use, about 40kB too much. The postbuild checks every page now, with the
  scripts, stylesheets and chunks it preloads, against the same 450kB and 550kB.
- A rate limit of a zibri api counts per client again. Behind traefik the api saw every request come from traefik, so
  all clients shared one limit, and one of them could use it up for everybody. The api trusts traefik now, with
  `security.trustProxy: 1` wherever it runs in docker.
- The first page of a website or an app loads only the icons it shows. The index of an icon package of Font Awesome is
  one module, which the build splits only as a whole, so every icon of every page loaded with the first one. The
  templates import each icon from its own file, which `allowedCommonJsDependencies` in `angular.json` allows, as
  `@service-soft/ui` does. The page for unknown urls is loaded only when one is opened.
- A zibri api builds with TypeScript 6. Its environment model imports `global-environment.model.ts` from the root of
  the workspace, which TypeScript 6 refuses outside of the `rootDir`. The api has `"rootDir": "../.."` in its
  `tsconfig.json`.
- The dev server of a website or an app with more than one language renders its pages. The libraries it prebundled
  called a `$localize` the localized build leaves out, so every page rendered on the server failed with
  `$localize is not a function`. The dev server builds them like production, with `"prebundle": false`.

### Upgrading an existing workspace

- In a zibri api whose tenants connect to a WebDAV server, like the Nextcloud of the workspace, add
  `ALLOWS_PRIVATE_NETWORKS` to `src/env.ts` and its provider to the start of `providers` in `src/providers.ts`, both
  as in the template, and import it there from `./env`.
- In a workspace with Nextcloud, add the name of its service to `NEXTCLOUD_TRUSTED_DOMAINS` of its service and of its
  background jobs in `dev.docker-compose.yaml` and `local.docker-compose.yaml`, such as
  `localhost ${cloud_sub_domain}.localhost cloud`. A Nextcloud installed before takes it with
  `occ config:system:set trusted_domains 2 --value=cloud`, see [Running occ](./docs/project-types/nextcloud.md#running-occ).
- Upgrade the libraries together. In every Angular project, set every `@service-soft` library but
  `@service-soft/eslint-config` to `^22.4.1`. In every zibri api and its contract library, set `zibri` and
  `zibri-contract` to `^3.3.0`, as the libraries 22.4 need `zibri-contract` 3.3. Run `npm install`, and follow
  [Upgrading from 3.2 of zibri](https://github.com/Service-Soft/zibri/blob/release/packages/zibri/docs/releases/CHANGELOG.md#upgrading-from-32).
  Its step on `env` is optional: the readers by name of the `src/env.ts` Monux wrote keep working. To read through
  `env` like a new api, take `src/env.ts` from the template, and replace each read by name, such as
  `requireEnv('DB_HOST')` with `env.db.host`.
- In a zibri api, add `"rootDir": "../.."` to the `compilerOptions` of its `tsconfig.json`.
- In a website or an app with more than one language, add `"prebundle": false` to the options of `serve` in
  `angular.json`.
- In a website or an app, to switch between light and dark, add the `ThemeSwitcherComponent` of
  `@service-soft/ui/theme-switcher` to the navbar in `src/app/navigation.ts`, and the `<script>` of the theme mode to the
  `<head>` of `src/index.html`, both as in the template.
- Replace `traefik:v3.6` with `traefik:v3.7` in `docker-compose.yaml`, `stage.docker-compose.yaml` and
  `local.docker-compose.yaml`.
- A workspace keeps its stage. To remove it, such as to run on a single server:
  1. On the stage server, if stage runs, stop it with `mx down`.
  2. Delete `stage.docker-compose.yaml` at the root of the workspace.
  3. Remove the lines `basic_auth_user=…` and `basic_auth_password=…` from `.env`, and `stage_root_domain=…` from
     `.env.public`.
  4. Delete `.htpasswd` at the root of the workspace, which only stage reads, and the line `.htpasswd` from
     `.gitignore`.
  5. In `global-environment.model.ts`, remove `stage_root_domain`, `basic_auth_user` and `basic_auth_password` from
     `StaticGlobalEnvironment`, keeping a comma after every value but the last. Remove
     `| 'stage.docker-compose.yaml'` from `type DockerComposeFileName`, and keep `type Env` as it is, with `'stage'`.
  6. In `calculationSchemaFor` of the same file, remove every `case 'stage.docker-compose.yaml':`: with its block
     `{ … }` where it has one, such as in `env` and every `<name>_base_url` and `<name>_domain`, and as the line alone
     where it falls through to the next case, such as in the `<name>_host` of a database. Remove the comment
     `// eslint-disable-next-line sonar/no-duplicate-string` right above such a case with it. A calculation of your
     own that reads `env.stage_root_domain` loses that case, too.
  7. Run `mx prepare` and `npm run build --workspaces --if-present`, which check the model.
- In a website, take `scripts/postbuild.mjs` and `src/fonts.css` from the template, and remove the budget of type
  `initial` from the production configuration in `angular.json`.
- In a zibri api, add `trustProxy: requireOneOfEnv('ENVIRONMENT', ZIBRI_ENVIRONMENTS) === 'production' ? 1 : false` to
  `security` in `src/application-options.base.ts`, or `trustProxy: env.environment === 'production' ? 1 : false` in
  an api that reads through `env`.
- In a website or an app, import each icon from its own file, like `@fortawesome/free-solid-svg-icons/faCheck`, add
  `"allowedCommonJsDependencies": ["@fortawesome/free-solid-svg-icons", "@fortawesome/free-brands-svg-icons"]` to the
  options of `build` in `angular.json`, and load the page for unknown urls with
  `loadComponent: async () => (await import('@service-soft/ngx-navigation/not-found')).NotFoundComponent`.
- In a website or an app, take `scripts/translations.mjs` from the template.
- In an app, to show the history of a user:
  1. Install `@service-soft/ngx-change-sets` in the app, such as with
     `npm i @service-soft/ngx-change-sets@^22.4.1 --workspace=apps/<app>`, and add
     `@import "@service-soft/ngx-change-sets";` to `src/styles.css`, below the one of `@service-soft/ngx-entity`.
  2. Take `src/app/app-change-set.service.ts` from the template, and add
     `provideChangeSetService(AppChangeSetService)` to the providers in `src/app/app.config.ts`.
  3. Add the property `changeSets` of the template to `User` in `src/app/models/user.model.ts`, with its imports.
  4. Take `edit` of the template in `src/app/pages/users/users.component.ts`, with its `injector`, and replace
     `[edit]="mayUpdate ? 'dialog' : undefined"` in `users.component.html` with `[opens]="mayUpdate"` and
     `(opened)="edit($event)"`.
  5. Run `npm run i18n` for the new texts.
- In a website or an app with more than one language, add `"baseHref": "/<subPath>/"` of the first language to the
  `development` configuration of `build` in `angular.json`. For each other language, add a configuration
  `development-<code>` to `build` with `localize: ["<code>"]` and its `baseHref`, one to `serve` with
  `"buildTarget": "<project>:build:development-<code>"`. In its `package.json`, add for every language the script
  `"start:<code>": "ng serve --port <port> --configuration <configuration>"`, with `development` for the first language
  and its port the one of the project, and for each other one `development-<code>` on the port of the project plus
  10000 for each language before it. Set `"start": "node scripts/start.mjs"` and copy
  [`scripts/start.mjs`](./templates/angular/scripts/start.mjs) without its first and last line, `{{#multilingual}}` and
  `{{/multilingual}}`. For every language, write `proxy.<code>.json` with an entry
  `"^/<subPath>(/|\\?|$)": { "target": "http://localhost:<port>", "ws": true }` per other language, and add
  `"proxyConfig": "proxy.<code>.json"` to its configuration of `serve`. In the `cors-origins.ts` of its api, add
  `const DEV_SERVER_URLS: string[] = ['http://localhost:<port>'];` with the port of each other language, pass it as
  the second argument of `resolveCorsOrigins`, and take its urls only when `environment.env === 'dev'`, like
  [`cors-origins.ts`](./templates/zibri/src/cors-origins.ts).
- Run `npm audit fix --audit-level=high` at the root of the workspace, which updates `cross-spawn` to 7.1 among others.
- In an app, set the budget of type `initial` in `angular.json` to `"maximumWarning": "1MB"` and
  `"maximumError": "1.5MB"`.
- In an app, copy [`components/auth-layout`](./templates/angular-app/src/app/components/auth-layout) into `src/app`
  and make the routes of `auth.routes.ts` the `children` of `{ path: '', component: AuthLayoutComponent }`, like
  [`auth.routes.ts`](./templates/angular-app/src/app/auth.routes.ts).

## 3.0.0 - 2026-11-21

Monux generates every project type again, from templates a workspace can read: on Angular 22, Tailwind CSS 4, zibri
3.2 and the `@service-soft` libraries. The generated Angular app is built for a zibri api. LoopBack and NestJS apis
are plain apis of their frameworks. Every generated project builds, lints without warnings, passes its tests and
starts with `mx up` in every environment. The tests of Monux check that by generating and starting the workspaces.

### Breaking changes

- The Angular app is generated for a zibri api, with the `@service-soft` libraries: `ngx-auth`, `ngx-entity`,
  `ngx-change-sets`, `ngx-pwa`, `ngx-navigation` and `ui`. It is no longer generated for LoopBack, and the
  `ngx-material-*` libraries are gone.
- LoopBack and NestJS apis are plain apis of their frameworks, without the `lbx-*` packages for auth, change sets and
  logging.
- Angular projects use Tailwind CSS 4, with a `theme.css` at the root of the workspace that every Angular project
  shares. The root `tailwind.config.js` is gone.
- Stage and production keep the certificates of Let's Encrypt in the volume `letsencrypt`, not in the folder
  `./letsencrypt`. Basic auth on stage is read from `.htpasswd` at the root of the workspace, which `mx prepare`
  writes, not from `./config`.
- `mx prepare` for stage and production needs `webserver_mail_host` and `webserver_mail_port` in a workspace that
  defines them, as a zibri api sends its mails there.
- `mx up` refuses to start the images of a zibri api whose `versions` folder does not record the version it runs.
- `mx prepare` no longer writes `robots.txt`. The `server.ts` of a website serves it.

### Added

- `mx generateComponent` adds a component to an Angular library.
- Localization of websites and apps: the languages are asked in `mx add`, each is a build of its own below its code,
  and `npm run i18n` brings new texts into the translation of every language.
- Restoring the workspace: when `mx init`, `mx add`, `mx prepare`, `mx generatePage` or `mx generateComponent` is
  interrupted or fails, the files of the workspace are restored as they were before it.
- The documentation in `docs/`, with a page per task and per project type.

### Changed

- `mx add zibri` generates the api with zibri 3.2, its contract library, its database, its default user and the
  routes the Angular app needs: users, tenants, invitations, roles and logs.
- `mx add angular` generates the app of a zibri api, with login, two factor authentication, password reset,
  invitations, users, tenants, logs, a tenant switcher and offline sync.
- `mx add angular-website` generates a prerendered website with imprint and privacy pages, SEO and `llms.txt` for
  each page, trackings that wait for consent, and fonts cut down to the letters it uses.
- `mx add angular-library` generates components as entry points of their own, with Storybook and AXE checks of every
  story.
- `mx generatePage` adds a page to a website with its description for search engines, and links it from the navbar,
  the footer or nowhere.

### Fixed

- The routers of traefik used the entrypoint `web_secure` and the resolver `ssl_resolver`, which traefik does not
  have, so no service was reached over HTTPS on stage and production.
- Basic auth on stage was never set up: the services were added without it, and the file of its credentials was never
  written.
- The redirect of `www` to the root domain matched any character in place of the dot.
- A `=` in a value of `.env` was dropped.
- `mx add` accepted an empty project name.
- The database prompt offered services of a type the project does not use.
- The arguments after the script of `mx <project> <script>` went to npm instead of the script.
- `mx run-all` ran outside of a workspace.
- `mx up <workspace>` and `mx down <workspace>` did not find the environment of that workspace from another directory.
- The workflow of `mx init` ran on whatever Node the runner had; it sets up Node 24.
- The Docker images used `node:20`, which is no longer supported; they use `node:24-slim`.

### Upgrading an existing workspace

1. In `stage.docker-compose.yaml`, give traefik the volume of the certificates and the file of basic auth, and remove
   its `entrypoint` and its `environment`:

   ```yaml
   # stage.docker-compose.yaml
   services:
       traefik:
           volumes:
               - letsencrypt:/letsencrypt
               - /var/run/docker.sock:/var/run/docker.sock:ro
               - ./.htpasswd:/config/.htpasswd:ro

   volumes:
       letsencrypt:
   ```

2. In `docker-compose.yaml`, the same without the line of `.htpasswd`.
3. In both files, replace `entrypoints=web_secure` with `entrypoints=websecure` and `certresolver=ssl_resolver` with
   `certresolver=sslresolver` in the labels of every service.
4. Add `.htpasswd` to `.gitignore`, and remove the folders `letsencrypt` and `config`. Traefik requests the
   certificates again on its next start.
5. Set `webserver_mail_host` and `webserver_mail_port` in the `.env` of stage and production, if the workspace defines
   them.
6. Run `mx up`, which writes `.htpasswd` and checks the rest.

Upgrading Monux does not change the projects of a workspace. To get what 3.0.0 generates for a project type, add a new
project of it with `mx add` and move your code over.
