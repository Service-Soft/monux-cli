import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';

import { FileMockUtilities, getMockConstants, inquireMock, MockConstants } from '../__testing__';
import { DATABASES_DIRECTORY_NAME } from '../constants';
import { FsUtilities, InquirerUtilities, PathUtilities, Question } from '../encapsulation';
import { DefaultEnvKeys, EnvUtilities } from '../env';
import { DbType } from './db-type.enum';
import { DbUtilities } from './db.utilities';

const mockConstants: MockConstants = getMockConstants('db-utilities');

describe('DbUtilities', () => {
    beforeEach(async () => {
        // compose files without the services of mx init, so what is compared is the database alone
        await FileMockUtilities.setup(mockConstants, undefined, {
            DOCKER_COMPOSE_YAML: '',
            DEV_DOCKER_COMPOSE_YAML: '',
            LOCAL_DOCKER_COMPOSE_YAML: '',
            STAGE_DOCKER_COMPOSE_YAML: ''
        });
    });

    test('createPostgresDatabase', async () => {
        const DB_SERVICE_NAME: string = 'postgresDb';
        const DATABASE_NAME: string = 'test';

        await DbUtilities['createPostgresDatabase'](DB_SERVICE_NAME, DATABASE_NAME);
        await DbUtilities['addDbInitConfig'](
            DB_SERVICE_NAME,
            {
                type: DbType.POSTGRES,
                nameEnvVariable: DefaultEnvKeys.dbName(DB_SERVICE_NAME, DATABASE_NAME),
                passwordEnvVariable: DefaultEnvKeys.dbPassword(DB_SERVICE_NAME, DATABASE_NAME),
                userEnvVariable: DefaultEnvKeys.dbUser(DB_SERVICE_NAME, DATABASE_NAME)
            }
        );
        const dockerComposeContent: string[] = await FsUtilities.readFileLines(mockConstants.DOCKER_COMPOSE_YAML);
        const devDockerComposeContent: string[] = await FsUtilities.readFileLines(mockConstants.DEV_DOCKER_COMPOSE_YAML);
        const initConfig: string[] = await FsUtilities.readFileLines(PathUtilities.resolve(mockConstants.PROJECT_DIR, DATABASES_DIRECTORY_NAME, 'postgres-db', '0.json'));

        expect(dockerComposeContent).toEqual([
            'services:',
            '',
            '    postgresDb:',
            '        image: postgres:16',
            '        restart: unless-stopped',
            '        volumes:',
            '            - postgres-db-data:/var/lib/postgresql/data',
            '            - ./databases/postgres-db/init:/docker-entrypoint-initdb.d',
            '        environment:',
            '            POSTGRES_PASSWORD: \${postgres_db_db_root_password}',
            '',
            'volumes:',
            '    postgres-db-data:'
        ]);
        expect(devDockerComposeContent).toEqual([
            'services:',
            '',
            '    postgresDb:',
            '        image: postgres:16',
            '        restart: unless-stopped',
            '        ports:',
            '            - 5432:5432',
            '        volumes:',
            '            - postgres-db-data:/var/lib/postgresql/data',
            '            - ./databases/postgres-db/init:/docker-entrypoint-initdb.d',
            '        environment:',
            '            POSTGRES_PASSWORD: \${postgres_db_db_root_password}',
            '',
            'volumes:',
            '    postgres-db-data:'
        ]);
        expect(initConfig).toEqual([
            '{',
            '    "type": "postgres",',
            '    "nameEnvVariable": "postgres_db_test_database",',
            '    "passwordEnvVariable": "postgres_db_test_db_password",',
            '    "userEnvVariable": "postgres_db_test_db_user"',
            '}'
        ]);
    });

    test('createMariaDbDatabase', async () => {
        const DB_SERVICE_NAME: string = 'mariaDb';
        const DATABASE_NAME: string = 'test';

        await DbUtilities['createMariaDbDatabase'](DB_SERVICE_NAME, DATABASE_NAME);
        await DbUtilities['addDbInitConfig'](
            DB_SERVICE_NAME,
            {
                type: DbType.MARIADB,
                nameEnvVariable: DefaultEnvKeys.dbName(DB_SERVICE_NAME, DATABASE_NAME),
                passwordEnvVariable: DefaultEnvKeys.dbPassword(DB_SERVICE_NAME, DATABASE_NAME),
                userEnvVariable: DefaultEnvKeys.dbUser(DB_SERVICE_NAME, DATABASE_NAME)
            }
        );

        const dockerComposeContent: string[] = await FsUtilities.readFileLines(mockConstants.DOCKER_COMPOSE_YAML);
        const devDockerComposeContent: string[] = await FsUtilities.readFileLines(mockConstants.DEV_DOCKER_COMPOSE_YAML);
        const initConfig: string[] = await FsUtilities.readFileLines(PathUtilities.resolve(mockConstants.PROJECT_DIR, DATABASES_DIRECTORY_NAME, 'maria-db', '0.json'));

        expect(dockerComposeContent).toEqual([
            'services:',
            '',
            '    mariaDb:',
            '        image: mariadb:11',
            '        restart: unless-stopped',
            '        volumes:',
            '            - maria-db-data:/var/lib/mysql',
            '            - ./databases/maria-db/init:/docker-entrypoint-initdb.d',
            '        environment:',
            '            MARIADB_ROOT_PASSWORD: \${maria_db_db_root_password}',
            '',
            'volumes:',
            '    maria-db-data:'
        ]);
        expect(devDockerComposeContent).toEqual([
            'services:',
            '',
            '    mariaDb:',
            '        image: mariadb:11',
            '        restart: unless-stopped',
            '        ports:',
            '            - 3306:3306',
            '        volumes:',
            '            - maria-db-data:/var/lib/mysql',
            '            - ./databases/maria-db/init:/docker-entrypoint-initdb.d',
            '        environment:',
            '            MARIADB_ROOT_PASSWORD: \${maria_db_db_root_password}',
            '',
            'volumes:',
            '    maria-db-data:'
        ]);
        expect(initConfig).toEqual([
            '{',
            '    "type": "mariadb",',
            '    "nameEnvVariable": "maria_db_test_database",',
            '    "passwordEnvVariable": "maria_db_test_db_password",',
            '    "userEnvVariable": "maria_db_test_db_user"',
            '}'
        ]);
    });

    test('createInitFiles', async () => {
        const MARIADB_SERVICE_NAME: string = 'mariaDb';
        const MARIADB_DATABASE_NAME: string = 'test';

        const POSTGRES_SERVICE_NAME: string = 'postgresDb';
        const POSTGRES_DATABASE_NAME: string = 'test2';

        await DbUtilities['createMariaDbDatabase'](MARIADB_SERVICE_NAME, MARIADB_DATABASE_NAME);
        await DbUtilities['addDbInitConfig'](
            MARIADB_SERVICE_NAME,
            {
                type: DbType.MARIADB,
                nameEnvVariable: DefaultEnvKeys.dbName(MARIADB_SERVICE_NAME, MARIADB_DATABASE_NAME),
                passwordEnvVariable: DefaultEnvKeys.dbPassword(MARIADB_SERVICE_NAME, MARIADB_DATABASE_NAME),
                userEnvVariable: DefaultEnvKeys.dbUser(MARIADB_SERVICE_NAME, MARIADB_DATABASE_NAME)
            }
        );
        await DbUtilities['createPostgresDatabase'](POSTGRES_SERVICE_NAME, POSTGRES_DATABASE_NAME);
        await DbUtilities['addDbInitConfig'](
            POSTGRES_SERVICE_NAME,
            {
                type: DbType.POSTGRES,
                nameEnvVariable: DefaultEnvKeys.dbName(POSTGRES_SERVICE_NAME, POSTGRES_DATABASE_NAME),
                passwordEnvVariable: DefaultEnvKeys.dbPassword(POSTGRES_SERVICE_NAME, POSTGRES_DATABASE_NAME),
                userEnvVariable: DefaultEnvKeys.dbUser(POSTGRES_SERVICE_NAME, POSTGRES_DATABASE_NAME)
            }
        );

        await DbUtilities.createInitFiles('dev.docker-compose.yaml', PathUtilities.resolve('.'));

        const postgresInitContent: string[] = await FsUtilities.readFileLines(PathUtilities.resolve(mockConstants.PROJECT_DIR, DATABASES_DIRECTORY_NAME, 'postgres-db', 'init', '0.sql'));
        const postgresPassword: string = await EnvUtilities.getEnvVariable(DefaultEnvKeys.dbPassword(POSTGRES_SERVICE_NAME, POSTGRES_DATABASE_NAME), 'dev.docker-compose.yaml', PathUtilities.resolve('.'));
        const mariadbInitContent: string[] = await FsUtilities.readFileLines(PathUtilities.resolve(mockConstants.PROJECT_DIR, DATABASES_DIRECTORY_NAME, 'maria-db', 'init', '0.sql'));
        const mariadbPassword: string = await EnvUtilities.getEnvVariable(DefaultEnvKeys.dbPassword(MARIADB_SERVICE_NAME, MARIADB_DATABASE_NAME), 'dev.docker-compose.yaml', PathUtilities.resolve('.'));

        expect(postgresInitContent).toEqual([
            '-- 1) Create DB if missing',
            'SELECT format(\'CREATE DATABASE %I\', \'test2\')',
            '    WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = \'test2\')\\gexec',
            '',
            '-- 2) Create user if missing',
            'SELECT format(',
            '    \'CREATE USER %I WITH PASSWORD %L\',',
            '    \'test2_user\',',
            `    '${postgresPassword}'`,
            ')',
            '    WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = \'test2_user\')\\gexec',
            '',
            '-- 3) Grant privileges',
            'GRANT ALL PRIVILEGES ON DATABASE "test2" TO "test2_user";',
            '\\connect test2',
            'GRANT ALL PRIVILEGES ON SCHEMA public TO test2_user;'
        ]);
        expect(mariadbInitContent).toEqual([
            'CREATE DATABASE IF NOT EXISTS `test`;',
            '',
            `CREATE USER IF NOT EXISTS 'test_user'@'%' IDENTIFIED BY '${mariadbPassword}';`,
            'GRANT ALL PRIVILEGES ON `test`.* TO \'test_user\'@\'%\';',
            '',
            'FLUSH PRIVILEGES;'
        ]);
    });

    test('configureDb offers only the database services of the type the project uses', async () => {
        await DbUtilities['createPostgresDatabase']('postgres', 'shop');
        await DbUtilities['createMariaDbDatabase']('mariadb', 'blog');
        // each project shares the service of its type, with a database named after the project
        const projects: string[] = ['api', 'wordpress', 'nest'];
        const services: string[] = ['postgres', 'mariadb', 'postgres'];
        const offered: unknown[] = [];
        const answer: ReturnType<typeof inquireMock> = inquireMock({
            get dbComposeService(): string {
                return services[offered.length - 1];
            },
            get databaseName(): string {
                return projects[offered.length - 1];
            }
        });
        InquirerUtilities['inquire'] = jest.fn((question: Question & { choices?: unknown }) => {
            if (question.name === 'dbComposeService') {
                offered.push(question.choices);
            }
            return answer(question);
        });

        // like zibri and LoopBack, then Wordpress, then Nest, which may use either
        await DbUtilities.configureDb('api', DbType.POSTGRES, PathUtilities.resolve('.'));
        await DbUtilities.configureDb('wordpress', DbType.MARIADB, PathUtilities.resolve('.'));
        await DbUtilities.configureDb('nest', undefined, PathUtilities.resolve('.'));
        expect(offered).toEqual([
            ['NEW', 'postgres'],
            ['NEW', 'mariadb'],
            ['NEW', 'postgres', 'mariadb']
        ]);
    });

    test('configureValKey adds a valkey service to a workspace without one, which every later project shares', async () => {
        InquirerUtilities['inquire'] = jest.fn(inquireMock({ valKeyComposeServiceName: 'cache' }));
        expect(await DbUtilities.configureValKey(PathUtilities.resolve('.'))).toBe('cache');

        const service: string[] = [
            'services:',
            '',
            '    cache:',
            '        image: valkey/valkey:8',
            '        restart: unless-stopped',
            '        command:',
            '            - valkey-server',
            '            - --requirepass',
            '            - ${cache_valkey_password}',
            '            - --appendonly',
            '            - yes'
        ];
        expect(await FsUtilities.readFileLines(mockConstants.DOCKER_COMPOSE_YAML)).toEqual([
            ...service,
            '        volumes:',
            '            - cache-data:/data',
            '',
            'volumes:',
            '    cache-data:'
        ]);
        expect(await FsUtilities.readFileLines(mockConstants.DEV_DOCKER_COMPOSE_YAML)).toEqual([
            ...service,
            '        ports:',
            '            - 6379:6379',
            '        volumes:',
            '            - cache-data:/data',
            '',
            'volumes:',
            '    cache-data:'
        ]);
        expect(await FsUtilities.readFile(mockConstants.ENV)).toMatch(/cache_valkey_password=\S{32}/);
        // localhost in dev, where the projects run on the machine, the service in docker everywhere else
        expect(await EnvUtilities.getEnvVariable(DefaultEnvKeys.valKeyHost('cache'), 'dev.docker-compose.yaml', PathUtilities.resolve('.')))
            .toBe('localhost');
        expect(await EnvUtilities.getEnvVariable(DefaultEnvKeys.valKeyHost('cache'), 'docker-compose.yaml', PathUtilities.resolve('.')))
            .toBe('cache');

        // a later project asks nothing and connects to the same service, which is no database of sql
        InquirerUtilities['inquire'] = jest.fn(inquireMock({}));
        expect(await DbUtilities.configureValKey(PathUtilities.resolve('.'))).toBe('cache');
        expect(await DbUtilities['getAvailableDatabases'](PathUtilities.resolve('.'))).toEqual([]);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });
});