import { describe, beforeEach, jest, test, expect, afterEach } from '@jest/globals';

import { FileMockUtilities, getMockConstants, MockConstants, inquireMock } from '../../__testing__';
import { DbType, DbUtilities } from '../../db';
import { DockerUtilities, FullyParsedDockerService } from '../../docker';
import { CPUtilities, InquirerUtilities, LogUtilities, PathUtilities } from '../../encapsulation';
import { DefaultEnvKeys } from '../../env';
import { DownCommand } from '../down';
import { UpCommand } from './up.command';

const mockConstants: MockConstants = getMockConstants('up-command');

describe('UpCommand', () => {
    beforeEach(async () => {
        await FileMockUtilities.setup(mockConstants, undefined, {
            DEV_DOCKER_COMPOSE_YAML: [
                'services:',
                '',
                '    adminer:',
                '        image: adminer',
                '        restart: unless-stopped',
                '        ports:',
                '            - 8080:8080'
            ]
        });
        InquirerUtilities['inquire'] = jest.fn(inquireMock({
            fileName: 'dev.docker-compose.yaml'
        }));
    });

    test('should run', async () => {
        const runningDockerServicesBeforeUp: FullyParsedDockerService[] = await DockerUtilities.findServices(false);

        const upCommand: UpCommand = new UpCommand();
        await upCommand.start(['u']);

        const runningDockerServicesAfterUp: FullyParsedDockerService[] = await DockerUtilities.findServices(false);
        expect(runningDockerServicesBeforeUp.length + 1).toEqual(runningDockerServicesAfterUp.length);

        const command: DownCommand = new DownCommand();
        await command.start(['d']);

        const runningDockerServicesAfterDown: FullyParsedDockerService[] = await DockerUtilities.findServices(false);

        expect(runningDockerServicesAfterDown.length).toEqual(runningDockerServicesBeforeUp.length);
    }, 20000 /** We call up and down. */);

    test('starts and stops a workspace that ran before from another directory, with the environment of that workspace', async () => {
        await new UpCommand().start(['u']);
        await new DownCommand().start(['d']);
        const runningBefore: number = (await DockerUtilities.findServices(false)).length;

        // a directory with no .env, outside of the workspace
        CPUtilities['cwd'] = PathUtilities.getDirectory(mockConstants.PROJECT_DIR);
        await new UpCommand().start(['u', 'up-command']);
        expect((await DockerUtilities.findServices(false)).length).toEqual(runningBefore + 1);

        await new DownCommand().start(['d', 'up-command']);
        expect((await DockerUtilities.findServices(false)).length).toEqual(runningBefore);
    }, 40000 /** We call up and down twice. */);

    // up alone kept the patch of a tag it pulled first, like traefik:v3.7, so security fixes never arrived
    test('pulls the images and the base images of the ones it builds before it starts them', async () => {
        const exec: jest.SpiedFunction<typeof CPUtilities.exec> = jest.spyOn(CPUtilities, 'exec');

        await new UpCommand().start(['u']);
        await new DownCommand().start(['d']);

        const commands: string[] = exec.mock.calls.map(([command]) => command);
        const pull: number = commands.findIndex(c => c.endsWith(' pull --ignore-buildable'));
        const build: number = commands.findIndex(c => c.endsWith(' build --pull'));
        const up: number = commands.findIndex(c => c.endsWith(' up --build -d'));
        expect(pull).toBeGreaterThan(-1);
        expect([pull < build, build < up]).toEqual([true, true]);
    }, 40000 /** We pull, call up and down. */);

    test('starts with the images there are when it cannot pull, like offline', async () => {
        const exec: (command: string, output?: boolean) => Promise<void> = CPUtilities.exec.bind(CPUtilities);
        // the registry is out of reach
        jest.spyOn(CPUtilities, 'exec').mockImplementation(async (command, output) => {
            if (command.endsWith(' pull --ignore-buildable')) {
                throw new Error('Error response from daemon: Get "https://registry-1.docker.io/v2/": dial tcp: lookup registry-1.docker.io: no such host');
            }
            await exec(command, output);
        });
        const warning: jest.SpiedFunction<typeof LogUtilities.warning> = jest.spyOn(LogUtilities, 'warning');
        const runningBefore: number = (await DockerUtilities.findServices(false)).length;

        await new UpCommand().start(['u']);

        expect((await DockerUtilities.findServices(false)).length).toEqual(runningBefore + 1);
        expect(warning).toHaveBeenCalledWith(expect.stringContaining('Could not pull the latest images'));
        await new DownCommand().start(['d']);
    }, 20000 /** We call up and down. */);

    // the image runs its init files only on its first start, with an empty volume, so a database added to a service
    // that started before, like the one of a Nextcloud added to the database of an api, was never created
    test('creates a database added to a database service that started before', async () => {
        await FileMockUtilities.setup(mockConstants, undefined, {
            DOCKER_COMPOSE_YAML: '',
            DEV_DOCKER_COMPOSE_YAML: '',
            LOCAL_DOCKER_COMPOSE_YAML: '',
            STAGE_DOCKER_COMPOSE_YAML: ''
        });
        const compose: string = 'docker compose -f dev.docker-compose.yaml -p up-command --env-file .env --env-file .env.public';
        try {
            // the database of a first project, created by the image on the first start
            await DbUtilities['createPostgresDatabase']('db', 'first');
            await DbUtilities['addDbInitConfig']('db', {
                type: DbType.POSTGRES,
                nameEnvVariable: DefaultEnvKeys.dbName('db', 'first'),
                passwordEnvVariable: DefaultEnvKeys.dbPassword('db', 'first'),
                userEnvVariable: DefaultEnvKeys.dbUser('db', 'first')
            });
            await new UpCommand().start(['u']);
            // a second project added later, sharing the service
            InquirerUtilities['inquire'] = jest.fn(inquireMock({
                fileName: 'dev.docker-compose.yaml',
                dbComposeService: 'db',
                databaseName: 'second'
            }));
            await DbUtilities.configureDb('second', DbType.POSTGRES, mockConstants.PROJECT_DIR);

            await new UpCommand().start(['u']);

            const databases: string = await CPUtilities.resolveOutput(
                `${compose} exec -T db psql -U postgres -tAc "SELECT datname FROM pg_database WHERE datname IN ('first', 'second') ORDER BY datname"`
            );
            expect(databases.split('\n')).toEqual(['first', 'second']);
            // and its user, who logs in to it
            const user: string = await CPUtilities.resolveOutput(
                `${compose} exec -T db psql -U postgres -tAc "SELECT rolname FROM pg_roles WHERE rolname = 'second_user'"`
            );
            expect(user).toBe('second_user');
        }
        finally {
            // with the volume, so the next run starts empty again
            await CPUtilities.exec(`${compose} down -v`);
        }
    }, 180000 /** We start a database twice, pulling its image first. */);

    afterEach(() => {
        jest.restoreAllMocks();
    });
});