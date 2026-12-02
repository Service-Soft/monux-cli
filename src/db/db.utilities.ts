
import { DATABASES_DIRECTORY_NAME, DEV_DOCKER_COMPOSE_FILE_NAME, GLOBAL_ENVIRONMENT_MODEL_FILE_NAME } from '../constants';
import { ComposeService, DockerComposeFileName, DockerUtilities } from '../docker';
import { CryptoUtilities, Dirent, FsUtilities, InquirerUtilities, JsonUtilities, PathUtilities, Path, QuestionsFor } from '../encapsulation';
import { DefaultEnvKeys, EnvironmentVariableKey, EnvUtilities } from '../env';
import { OmitStrict } from '../types';
import { StringUtilities } from '../utilities';
import { DbType } from './db-type.enum';
import { dbTypeQuestion } from './db-type.question';
import { MariaDbConfig, mariaDbConfigQuestions } from './maria-db.questions';
import { PostgresDbConfig, postgresDbConfigQuestions } from './postgres-db.questions';
import { ValKeyConfig, valKeyConfigQuestions } from './val-key.questions';

/**
 * Configuration for selecting a database.
 */
type DbConfig = {
    /**
     * The database service to be used by the api.
     */
    dbComposeServiceName: string,
    /**
     * The name of the database.
     */
    databaseName: string,
    /**
     * The type of the database.
     */
    dbType: DbType
};

/**
 * Configuration for creating a bash init script.
 */
type DbInitConfig = {
    /**
     * The type od the database system to use.
     */
    type: DbType,
    /**
     * The variable key for the database name.
     */
    nameEnvVariable: EnvironmentVariableKey,
    /**
     * The variable key for the database user.
     */
    userEnvVariable: EnvironmentVariableKey,
    /**
     * The variable key for the database users password.
     */
    passwordEnvVariable: EnvironmentVariableKey
};

/**
 * Utilities for handling databases.
 */
export abstract class DbUtilities {

    private static readonly POSTGRES_VERSION: number = 16;

    private static readonly MARIADB_VERSION: number = 11;

    // the major version zibri tests its valkey data source against
    private static readonly VALKEY_VERSION: number = 8;

    // which tells a valkey service apart from the other services of the workspace
    private static readonly VALKEY_IMAGE: string = 'valkey/valkey';

    private static readonly VALKEY_PORT: number = 6379;

    /**
     * Creates the bash init files for setting up default databases and users.
     * @param fileName - The docker compose file get the variables for.
     * @param rootDir - The directory of the Monux monorepo.
     */
    static async createInitFiles(fileName: DockerComposeFileName, rootDir: string): Promise<void> {
        const dbs: ComposeService[] = await this.getAvailableDatabases(rootDir);
        for (const db of dbs) {
            const configs: DbInitConfig[] = await this.getInitConfigsForDb(db.name, rootDir);
            const initFolder: Path = PathUtilities.resolve(rootDir, DATABASES_DIRECTORY_NAME, StringUtilities.toKebabCase(db.name), 'init');
            for (let i: number = 0; i < configs.length; i++) {
                const initFileSql: Path = PathUtilities.resolve(initFolder, `${i}.sql`);
                await FsUtilities.rm(initFileSql);
                await this.createInitFile(configs[i], initFileSql, fileName, rootDir);
            }
        }
    }

    private static async createInitFile(
        config: DbInitConfig,
        initFileSql: Path,
        fileName: DockerComposeFileName,
        rootDir: string
    ): Promise<void> {
        const dbName: string = await EnvUtilities.getEnvVariable(config.nameEnvVariable, fileName, rootDir);
        const dbUser: string = await EnvUtilities.getEnvVariable(config.userEnvVariable, fileName, rootDir);
        const dbPassword: string = await EnvUtilities.getEnvVariable(config.passwordEnvVariable, fileName, rootDir);

        switch (config.type) {
            case DbType.POSTGRES: {
                await FsUtilities.createFile(
                    initFileSql,
                    [
                        '-- 1) Create DB if missing',
                        `SELECT format('CREATE DATABASE %I', '${dbName}')`,
                        `    WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = '${dbName}')\\gexec`,
                        '',
                        '-- 2) Create user if missing',
                        'SELECT format(',
                        '    \'CREATE USER %I WITH PASSWORD %L\',',
                        `    '${dbUser}',`,
                        `    '${dbPassword}'`,
                        ')',
                        `    WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '${dbUser}')\\gexec`,
                        '',
                        '-- 3) Grant privileges',
                        `GRANT ALL PRIVILEGES ON DATABASE "${dbName}" TO "${dbUser}";`,
                        `\\connect ${dbName}`,
                        `GRANT ALL PRIVILEGES ON SCHEMA public TO ${dbUser};`
                    ]
                );
                break;
            }
            case DbType.MARIADB: {
                await FsUtilities.createFile(
                    initFileSql,
                    [
                        `CREATE DATABASE IF NOT EXISTS \`${dbName}\`;`,
                        '',
                        `CREATE USER IF NOT EXISTS '${dbUser}'@'%' IDENTIFIED BY '${dbPassword}';`,
                        `GRANT ALL PRIVILEGES ON \`${dbName}\`.* TO '${dbUser}'@'%';`,
                        '',
                        'FLUSH PRIVILEGES;'
                    ]
                );

            }
        }
    }

    private static async getInitConfigsForDb(db: string, rootDir: string): Promise<DbInitConfig[]> {
        const dbFolder: Dirent[] = await FsUtilities.readdir(
            PathUtilities.resolve(rootDir, DATABASES_DIRECTORY_NAME, StringUtilities.toKebabCase(db))
        );
        const configFilePaths: Path[] = dbFolder
            .filter(e => e.name.endsWith('.json'))
            .map(e => PathUtilities.resolve(e.parentPath, e.name));
        return await Promise.all(configFilePaths.map(async p => await FsUtilities.parseFileAs(p)));
    }

    /**
     * Configures a db.
     * Prompts the user for selecting an existing one or creates a new.
     * @param projectName - The name of the project to configure this database for.
     * @param dbType - The type of database to configure. If omitted, the user is prompted for input.
     * @param rootDir - The directory of the Monux monorepo.
     * @returns The name of the database service.
     */
    static async configureDb(projectName: string, dbType: DbType | undefined, rootDir: string): Promise<DbConfig> {
        const baseDbQuestions: QuestionsFor<OmitStrict<DbConfig, 'dbType'>> = {
            dbComposeServiceName: {
                type: 'select',
                name: 'dbComposeService',
                message: 'Database compose service',
                // only those of the type the project uses, when it uses one
                choices: [
                    'NEW',
                    ...(await this.getAvailableDatabases(rootDir))
                        .filter(db => dbType == undefined || db.image?.startsWith(dbType) === true)
                        .map(db => db.name)
                ],
                default: 'NEW'
            },
            databaseName: {
                type: 'input',
                name: 'databaseName',
                message: 'Database name',
                default: projectName
            }
        };
        const baseDbConfig: OmitStrict<DbConfig, 'dbType'> = await InquirerUtilities.prompt(baseDbQuestions);

        if (baseDbConfig.dbComposeServiceName !== 'NEW') {
            const type: DbType = await this.getDbTypeForService(baseDbConfig.dbComposeServiceName, rootDir);
            const user: string = `${StringUtilities.toSnakeCase(baseDbConfig.databaseName)}_user`;
            const password: string = CryptoUtilities.generatePassword();
            await EnvUtilities.addStaticVariable({
                key: DefaultEnvKeys.dbPassword(baseDbConfig.dbComposeServiceName, baseDbConfig.databaseName),
                value: password,
                required: true,
                type: 'string'
            }, false);
            await EnvUtilities.addStaticVariable({
                key: DefaultEnvKeys.dbUser(baseDbConfig.dbComposeServiceName, baseDbConfig.databaseName),
                value: user,
                required: true,
                type: 'string'
            }, false);
            await EnvUtilities.addStaticVariable({
                key: DefaultEnvKeys.dbName(baseDbConfig.dbComposeServiceName, baseDbConfig.databaseName),
                value: baseDbConfig.databaseName,
                required: true,
                type: 'string'
            }, false);
            await this.addDbInitConfig(baseDbConfig.dbComposeServiceName, {
                type,
                nameEnvVariable: DefaultEnvKeys.dbName(baseDbConfig.dbComposeServiceName, baseDbConfig.databaseName),
                passwordEnvVariable: DefaultEnvKeys.dbPassword(baseDbConfig.dbComposeServiceName, baseDbConfig.databaseName),
                userEnvVariable: DefaultEnvKeys.dbUser(baseDbConfig.dbComposeServiceName, baseDbConfig.databaseName)
            });
            return { ...baseDbConfig, dbType: type };
        }

        dbType = dbType ?? (await InquirerUtilities.prompt(dbTypeQuestion)).dbType;
        switch (dbType) {
            case DbType.POSTGRES: {
                const dbConfig: PostgresDbConfig = {
                    ...await InquirerUtilities.prompt(postgresDbConfigQuestions),
                    databaseName: baseDbConfig.databaseName,
                    dbType: dbType
                };
                await this.createPostgresDatabase(dbConfig.dbComposeServiceName, dbConfig.databaseName);
                await this.addDbInitConfig(dbConfig.dbComposeServiceName, {
                    type: dbConfig.dbType,
                    nameEnvVariable: DefaultEnvKeys.dbName(dbConfig.dbComposeServiceName, dbConfig.databaseName),
                    passwordEnvVariable: DefaultEnvKeys.dbPassword(dbConfig.dbComposeServiceName, dbConfig.databaseName),
                    userEnvVariable: DefaultEnvKeys.dbUser(dbConfig.dbComposeServiceName, dbConfig.databaseName)
                });
                return dbConfig;
            }
            case DbType.MARIADB: {
                const dbConfig: MariaDbConfig = {
                    ...await InquirerUtilities.prompt(mariaDbConfigQuestions),
                    databaseName: baseDbConfig.databaseName,
                    dbType: dbType
                };
                await this.createMariaDbDatabase(dbConfig.dbComposeServiceName, dbConfig.databaseName);
                await this.addDbInitConfig(dbConfig.dbComposeServiceName, {
                    type: dbConfig.dbType,
                    nameEnvVariable: DefaultEnvKeys.dbName(dbConfig.dbComposeServiceName, dbConfig.databaseName),
                    passwordEnvVariable: DefaultEnvKeys.dbPassword(dbConfig.dbComposeServiceName, dbConfig.databaseName),
                    userEnvVariable: DefaultEnvKeys.dbUser(dbConfig.dbComposeServiceName, dbConfig.databaseName)
                });
                return dbConfig;
            }
        }
    }

    /**
     * Configures the valkey service a project uses: the one of the workspace, or a new one when it has none.
     * Prompts the user for the name of a new service, or for the one to use when the workspace has several.
     * @param rootDir - The directory of the Monux monorepo.
     * @returns The name of the valkey service.
     */
    static async configureValKey(rootDir: string): Promise<string> {
        const services: string[] = (await DockerUtilities.getComposeServices(rootDir))
            .filter(s => this.isValKeyService(s))
            .map(s => s.name);
        // the projects of a workspace share one valkey, which keeps their keys apart by their prefixes
        if (services.length === 1) {
            return services[0];
        }
        if (services.length > 1) {
            const existingQuestions: QuestionsFor<ValKeyConfig> = {
                valKeyComposeServiceName: {
                    type: 'select',
                    name: 'valKeyComposeService',
                    message: 'Valkey compose service',
                    choices: services,
                    default: services[0]
                }
            };
            return (await InquirerUtilities.prompt(existingQuestions)).valKeyComposeServiceName;
        }
        const config: ValKeyConfig = await InquirerUtilities.prompt(valKeyConfigQuestions);
        await this.createValKeyService(config.valKeyComposeServiceName);
        return config.valKeyComposeServiceName;
    }

    private static async createValKeyService(serviceName: string): Promise<void> {
        const serviceDefinition: ComposeService = {
            name: serviceName,
            image: `${this.VALKEY_IMAGE}:${this.VALKEY_VERSION}`,
            // every write in an append only file as well, so that a data source of zibri keeps what it wrote when the
            // service stops unexpectedly, where the snapshots valkey takes by default lose the last minutes
            command: [
                'valkey-server',
                '--requirepass',
                `\${${DefaultEnvKeys.valKeyPassword(serviceName)}}`,
                '--appendonly',
                'yes'
            ],
            volumes: [`${StringUtilities.toKebabCase(serviceName)}-data:/data`]
        };
        await DockerUtilities.addServiceToCompose(serviceDefinition, this.VALKEY_PORT, this.VALKEY_PORT, false, false);
        await DockerUtilities.addVolumeToComposeFiles(`${StringUtilities.toKebabCase(serviceName)}-data`);
        await DockerUtilities.addServiceToCompose(
            {
                ...serviceDefinition,
                ports: [{ external: this.VALKEY_PORT, internal: this.VALKEY_PORT }]
            },
            this.VALKEY_PORT,
            this.VALKEY_PORT,
            false,
            false,
            undefined,
            DEV_DOCKER_COMPOSE_FILE_NAME
        );
        await EnvUtilities.addStaticVariable({
            key: DefaultEnvKeys.valKeyPassword(serviceName),
            value: CryptoUtilities.generatePassword(),
            required: true,
            type: 'string'
        }, false);
        // the calculation is written into the global environment model as it is, so the names of the compose files stay
        // literals, and a comment inside it would be written there as well
        /* eslint-disable sonar/no-duplicate-string */
        await EnvUtilities.addCalculatedVariable({
            key: DefaultEnvKeys.valKeyHost(serviceName),
            required: true,
            type: 'string',
            value: (env, fileName) => {
                switch (fileName) {
                    case 'dev.docker-compose.yaml': {
                        return 'localhost';
                    }
                    case 'stage.docker-compose.yaml':
                    case 'docker-compose.yaml':
                    case 'local.docker-compose.yaml': {
                        return 'VALKEY_SERVICE_NAME_PLACEHOLDER';
                    }
                }
            }
        });
        /* eslint-enable sonar/no-duplicate-string */
        await FsUtilities.replaceInFile(
            PathUtilities.resolve(GLOBAL_ENVIRONMENT_MODEL_FILE_NAME),
            'VALKEY_SERVICE_NAME_PLACEHOLDER',
            serviceName
        );
    }

    private static isValKeyService(service: ComposeService): boolean {
        return service.image?.startsWith(this.VALKEY_IMAGE) === true;
    }

    private static async getDbTypeForService(serviceName: string, rootDir: string): Promise<DbType> {
        const foundServices: ComposeService[] = (await this.getAvailableDatabases(rootDir)).filter(s => s.name === serviceName);
        if (!foundServices.length) {
            throw new Error(`Could not determine db type for service "${serviceName}": Not Found.`);
        }
        if (!this.isDatabaseService(foundServices[0])) {
            throw new Error(`Could not determine db type for service "${serviceName}": Not a database.`);
        }
        const image: string = foundServices[0].image as string;
        if (image.startsWith(DbType.POSTGRES)) {
            return DbType.POSTGRES;
        }
        if (image.startsWith(DbType.MARIADB)) {
            return DbType.MARIADB;
        }
        throw new Error(`Could not determine db type for service "${serviceName}": Unknown image: ${image}`);
    }

    private static async addDbInitConfig(dbComposeServiceName: string, data: DbInitConfig): Promise<void> {
        const dbFolder: string = PathUtilities.resolve(DATABASES_DIRECTORY_NAME, StringUtilities.toKebabCase(dbComposeServiceName));
        await FsUtilities.mkdir(PathUtilities.resolve(dbFolder, 'init'));

        let created: boolean = false;
        let i: number = 0;
        while (!created) {
            const configFile: Path = PathUtilities.resolve(dbFolder, `${i}.json`);
            if (await FsUtilities.exists(configFile)) {
                i++;
                continue;
            }
            await FsUtilities.createFile(configFile, JsonUtilities.stringify(data));
            created = true;
        }
    }

    private static async getAvailableDatabases(rootDir: string): Promise<ComposeService[]> {
        const services: ComposeService[] = await DockerUtilities.getComposeServices(rootDir);
        return services.filter(s => this.isDatabaseService(s));
    }

    private static async createMariaDbDatabase(dbServiceName: string, databaseName: string): Promise<void> {
        const user: string = `${StringUtilities.toSnakeCase(databaseName)}_user`;
        const password: string = CryptoUtilities.generatePassword();
        const rootPassword: string = CryptoUtilities.generatePassword();

        const serviceDefinition: ComposeService = {
            name: dbServiceName,
            image: `mariadb:${this.MARIADB_VERSION}`,
            volumes: [
                `${StringUtilities.toKebabCase(dbServiceName)}-data:/var/lib/mysql`,
                `./${DATABASES_DIRECTORY_NAME}/${StringUtilities.toKebabCase(dbServiceName)}/init:/docker-entrypoint-initdb.d`
            ],
            environment: [
                {
                    key: 'MARIADB_ROOT_PASSWORD',
                    value: `\${${DefaultEnvKeys.dbRootPassword(dbServiceName)}}`
                }
            ]
        };
        await DockerUtilities.addServiceToCompose(serviceDefinition, 3306, 3306, false, false, undefined);
        await DockerUtilities.addVolumeToComposeFiles(`${StringUtilities.toKebabCase(dbServiceName)}-data`);
        await DockerUtilities.addServiceToCompose(
            {
                ...serviceDefinition,
                ports: [{ external: 3306, internal: 3306 }]
            },
            3306,
            3306,
            false,
            false,
            undefined,
            DEV_DOCKER_COMPOSE_FILE_NAME
        );
        await EnvUtilities.addStaticVariable({
            key: DefaultEnvKeys.dbPassword(dbServiceName, databaseName),
            value: password,
            required: true,
            type: 'string'
        }, false);
        await EnvUtilities.addStaticVariable({
            key: DefaultEnvKeys.dbUser(dbServiceName, databaseName),
            value: user,
            required: true,
            type: 'string'
        }, false);
        await EnvUtilities.addStaticVariable({
            key: DefaultEnvKeys.dbName(dbServiceName, databaseName),
            value: databaseName,
            required: true,
            type: 'string'
        }, false);
        await EnvUtilities.addStaticVariable({
            key: DefaultEnvKeys.dbRootPassword(dbServiceName),
            value: rootPassword,
            required: true,
            type: 'string'
        }, false);

        await EnvUtilities.addCalculatedVariable({
            key: DefaultEnvKeys.dbHost(dbServiceName),
            required: true,
            type: 'string',
            value: (env, fileName) => {
                switch (fileName) {
                    case 'dev.docker-compose.yaml': {
                        return 'localhost';
                    }
                    case 'stage.docker-compose.yaml':
                    case 'docker-compose.yaml':
                    case 'local.docker-compose.yaml': {
                        return 'DB_SERVICE_NAME_PLACEHOLDER';
                    }
                }

            }
        });

        await FsUtilities.replaceInFile(
            PathUtilities.resolve(GLOBAL_ENVIRONMENT_MODEL_FILE_NAME),
            'DB_SERVICE_NAME_PLACEHOLDER',
            dbServiceName
        );
    }

    private static async createPostgresDatabase(dbServiceName: string, databaseName: string): Promise<void> {
        const user: string = `${StringUtilities.toSnakeCase(databaseName)}_user`;
        const password: string = CryptoUtilities.generatePassword();
        const rootPassword: string = CryptoUtilities.generatePassword();

        const serviceDefinition: ComposeService = {
            name: dbServiceName,
            image: `postgres:${this.POSTGRES_VERSION}`,
            volumes: [
                `${StringUtilities.toKebabCase(dbServiceName)}-data:/var/lib/postgresql/data`,
                `./${DATABASES_DIRECTORY_NAME}/${StringUtilities.toKebabCase(dbServiceName)}/init:/docker-entrypoint-initdb.d`
            ],
            environment: [
                {
                    key: 'POSTGRES_PASSWORD',
                    value: `\${${DefaultEnvKeys.dbRootPassword(dbServiceName)}}`
                }
            ]
        };
        await DockerUtilities.addServiceToCompose(serviceDefinition, 5432, 5432, false, false);
        await DockerUtilities.addVolumeToComposeFiles(`${StringUtilities.toKebabCase(dbServiceName)}-data`);
        await DockerUtilities.addServiceToCompose(
            {
                ...serviceDefinition,
                ports: [{ external: 5432, internal: 5432 }]
            },
            5432,
            5432,
            false,
            false,
            undefined,
            DEV_DOCKER_COMPOSE_FILE_NAME
        );
        await EnvUtilities.addStaticVariable({
            key: DefaultEnvKeys.dbPassword(dbServiceName, databaseName),
            value: password,
            required: true,
            type: 'string'
        }, false);
        await EnvUtilities.addStaticVariable({
            key: DefaultEnvKeys.dbUser(dbServiceName, databaseName),
            value: user,
            required: true,
            type: 'string'
        }, false);
        await EnvUtilities.addStaticVariable({
            key: DefaultEnvKeys.dbName(dbServiceName, databaseName),
            value: databaseName,
            required: true,
            type: 'string'
        }, false);
        await EnvUtilities.addStaticVariable({
            key: DefaultEnvKeys.dbRootPassword(dbServiceName),
            value: rootPassword,
            required: true,
            type: 'string'
        }, false);

        await EnvUtilities.addCalculatedVariable({
            key: DefaultEnvKeys.dbHost(dbServiceName),
            required: true,
            type: 'string',
            value: (env, fileName) => {
                switch (fileName) {
                    case 'dev.docker-compose.yaml': {
                        return 'localhost';
                    }
                    case 'stage.docker-compose.yaml':
                    case 'docker-compose.yaml':
                    case 'local.docker-compose.yaml': {
                        return 'DB_SERVICE_NAME_PLACEHOLDER';
                    }
                }

            }
        });
        await FsUtilities.replaceInFile(
            PathUtilities.resolve(GLOBAL_ENVIRONMENT_MODEL_FILE_NAME),
            'DB_SERVICE_NAME_PLACEHOLDER',
            dbServiceName
        );
    }

    private static isDatabaseService(service: ComposeService): boolean {
        return !service.image ? false : !(Object.values(DbType).find(t => !!service.image && service.image.startsWith(t)) == undefined);
    }
}