import { Command } from './commands/command.enum';
import { ChalkUtilities } from './encapsulation/chalk.utilities';

/**
 * The base command of the cli.
 */
export const CLI_BASE_COMMAND: string = 'mx';

/**
 * The name of the workspace file.
 */
export const WORKSPACE_FILE_NAME: string = `${CLI_BASE_COMMAND}.workspace.json`;

/**
 * The name of the package json file.
 */
export const PACKAGE_JSON_FILE_NAME: string = 'package.json';

/**
 * The name of the directory where all projects that can be started as webservers are found.
 */
export const APPS_DIRECTORY_NAME: string = 'apps';

/**
 * The name of the directory where all the libraries can be found.
 */
export const LIBS_DIRECTORY_NAME: string = 'libs';

/**
 * The databases directory. Used to store startup configuration.
 */
export const DATABASES_DIRECTORY_NAME: string = 'databases';

/**
 * The name of the production docker compose file.
 */
export const PROD_DOCKER_COMPOSE_FILE_NAME: 'docker-compose.yaml' = 'docker-compose.yaml';

/**
 * The name of the dev docker compose file.
 */
export const DEV_DOCKER_COMPOSE_FILE_NAME: 'dev.docker-compose.yaml' = 'dev.docker-compose.yaml';

/**
 * The name of the local docker compose file.
 */
export const LOCAL_DOCKER_COMPOSE_FILE_NAME: 'local.docker-compose.yaml' = 'local.docker-compose.yaml';

/**
 * The name of the stage docker compose file.
 */
export const STAGE_DOCKER_COMPOSE_FILE_NAME: 'stage.docker-compose.yaml' = 'stage.docker-compose.yaml';

/**
 * The name of the docker compose file.
 */
export const DOCKER_FILE_NAME: string = 'Dockerfile';

/**
 * The name of the .env file.
 */
export const ENV_FILE_NAME: string = '.env';

/**
 * The name of the .env-public file.
 */
export const ENV_PUBLIC_FILE_NAME: string = '.env.public';

/**
 * The name of the environment.ts file.
 */
export const ENVIRONMENT_TS_FILE_NAME: string = 'environment.ts';

/**
 * The name of the environment.model.ts file.
 */
export const ENVIRONMENT_MODEL_TS_FILE_NAME: string = 'environment.model.ts';

/**
 * The name of the global-environment.model.ts.
 */
export const GLOBAL_ENVIRONMENT_MODEL_FILE_NAME: string = 'global-environment.model.ts';

/**
 * The name of the eslint config file.
 */
export const ESLINT_CONFIG_FILE_NAME: string = 'eslint.config.mjs';

// eslint-disable-next-line jsdoc/require-jsdoc
export const CSPELL_WORDS_FILE_NAME: string = 'cspell.words.txt';

/**
 * The name of the tailwind config file.
 */
export const TAILWIND_CONFIG_FILE_NAME: string = 'tailwind.config.js';

/**
 * The name of the ts config file.
 */
export const TS_CONFIG_FILE_NAME: string = 'tsconfig.json';

/**
 * The name of the base ts config file.
 */
export const BASE_TS_CONFIG_FILE_NAME: string = 'tsconfig.base.json';

/**
 * The name of the angular json file.
 */
export const ANGULAR_JSON_FILE_NAME: string = 'angular.json';

/**
 * The name of the angular routes file.
 */
export const ANGULAR_ROUTES_FILE_NAME: string = 'routes.ts';

/**
 * The name of the angular server routes file.
 */
export const ANGULAR_SERVER_ROUTES_FILE_NAME: string = 'server.routes.ts';

/**
 * The name of the angular app component file.
 */
export const ANGULAR_APP_COMPONENT_FILE_NAME: string = 'app.ts';

/**
 * Name of the .gitignore file.
 */
export const GIT_IGNORE_FILE_NAME: string = '.gitignore';

/**
 * The name of the angular app config file.
 */
export const APP_CONFIG_FILE_NAME: string = 'app.config.ts';

/**
 * The name of the angular app server config file.
 */
export const APP_CONFIG_SERVER_FILE_NAME: string = 'app.config.server.ts';

/**
 * The name of the angular ng package file.
 */
export const NG_PACKAGE_FILE_NAME: string = 'ng-package.json';

/**
 * The icon packages of Font Awesome, whose files of one icon each are CommonJS. An Angular project imports each icon from
 * its own file, like @service-soft/ui does, so it loads with the pages that use it, and allows them in its build, which
 * silences the warning about CommonJS.
 */
export const FONT_AWESOME_ICON_PACKAGES: string[] = ['@fortawesome/free-solid-svg-icons', '@fortawesome/free-brands-svg-icons'];

/**
 * The name of the nest cli file.
 */
export const NEST_CLI_FILE_NAME: string = 'nest-cli.json';

/**
 * The message to notify the user of the help command.
 */
export const MORE_INFORMATION_MESSAGE: string = `Run ${ChalkUtilities.secondary(
    `${CLI_BASE_COMMAND} ${Command.HELP}`
)} for more information.`;