import { faker } from '@faker-js/faker';
import { beforeEach, describe, expect, test } from '@jest/globals';

import { fakeComposeService, FileMockUtilities, getMockConstants, MockConstants } from '../__testing__';
import { PROD_DOCKER_COMPOSE_FILE_NAME, STAGE_DOCKER_COMPOSE_FILE_NAME } from '../constants';
import { FsUtilities, PathUtilities, YamlUtilities } from '../encapsulation';
import { DefaultEnvKeys, EnvUtilities } from '../env';
import { ComposeDefinition, ComposeService } from './compose-file.model';
import { TRAEFIK_COMPRESSION_LABEL, TRAEFIK_ENABLE_LABEL } from './docker-traefik.utilities';
import { DockerUtilities } from './docker.utilities';
import { ParsedDockerCompose } from './parsed-docker-compose.model';

const mockConstants: MockConstants = getMockConstants('docker-utilities');

describe('DockerUtilities', () => {
    beforeEach(async () => {
        await FileMockUtilities.setup(mockConstants, []);

        const fakeEmail: string = faker.internet.email();
        await EnvUtilities.init('test.com', 'test-staging.com', 'user', 'password');
        await DockerUtilities.createComposeFiles(fakeEmail, true);

        const initialDockerComposeContent: string[] = await FsUtilities.readFileLines(mockConstants.DOCKER_COMPOSE_YAML);
        expect(initialDockerComposeContent).toEqual([
            'services:',
            '',
            '    traefik:',
            '        image: traefik:v3.7',
            '        restart: unless-stopped',
            '        command:',
            '            - --providers.docker=true',
            '            - --providers.docker.exposedbydefault=false',
            '            - --entryPoints.web.address=:80',
            '            - --entryPoints.websecure.address=:443',
            '            - --entrypoints.web.http.redirections.entrypoint.to=websecure',
            '            - --entryPoints.web.http.redirections.entrypoint.scheme=https',
            '            - --entrypoints.websecure.asDefault=true',
            '            - --certificatesresolvers.sslresolver.acme.httpchallenge=true',
            '            - --certificatesresolvers.sslresolver.acme.httpchallenge.entrypoint=web',
            `            - --certificatesresolvers.sslresolver.acme.email=${fakeEmail}`,
            '            - --certificatesresolvers.sslresolver.acme.storage=/letsencrypt/acme.json',
            '        ports:',
            '            - 80:80',
            '            - 443:443',
            '        volumes:',
            '            - letsencrypt:/letsencrypt',
            '            - /var/run/docker.sock:/var/run/docker.sock:ro',
            '',
            // the certificates, in a volume rather than a folder of the workspace
            'volumes:',
            '    letsencrypt:'
        ]);
    });

    test('createDockerCompose with prod service', async () => {
        const def: ComposeService = fakeComposeService();
        await DockerUtilities.addServiceToCompose(def, 4000, 4200, true, true, def.name);
        const prodFileContent: ComposeDefinition = await DockerUtilities['yamlToComposeDefinition'](mockConstants.DOCKER_COMPOSE_YAML);
        const prodService: ComposeService = prodFileContent.services[1];
        expect({
            ...def,
            labels: [
                ...def.labels ?? [],
                TRAEFIK_ENABLE_LABEL,
                `traefik.http.routers.${def.name}.rule=Host(\`\${${def.name}_sub_domain}.\${prod_root_domain}\`)`,
                `traefik.http.routers.${def.name}.entrypoints=websecure`,
                `traefik.http.routers.${def.name}.tls.certresolver=sslresolver`,
                `traefik.http.services.${def.name}.loadbalancer.server.port=4000`,
                TRAEFIK_COMPRESSION_LABEL,
                `traefik.http.routers.${def.name}.middlewares=compression`
            ]
        }).toEqual(prodService);

        const localFileContent: ComposeDefinition = await DockerUtilities['yamlToComposeDefinition'](mockConstants.LOCAL_DOCKER_COMPOSE_YAML);
        const localService: ComposeService = localFileContent.services[1];
        expect({
            ...def,
            labels: [
                ...def.labels ?? [],
                TRAEFIK_ENABLE_LABEL,
                `traefik.http.routers.${def.name}.rule=Host(\`\${${def.name}_sub_domain}.localhost\`)`,
                `traefik.http.routers.${def.name}.entrypoints=web`,
                `traefik.http.services.${def.name}.loadbalancer.server.port=4000`,
                TRAEFIK_COMPRESSION_LABEL,
                `traefik.http.routers.${def.name}.middlewares=compression`
            ]
        }).toEqual(localService);

        // Dev service does not need to be checked, as the service is not added there automatically
    });

    test('createDockerCompose with dev service', async () => {
        //TODO: Add test
    });

    test('keeps the keys a developer added to a compose file when it adds a service and a volume', async () => {
        const api: ComposeService = { name: 'api', image: 'traefik/whoami:v1.11' };
        await DockerUtilities.addServiceToCompose(api, 3000, 3000, true, false, 'api');

        // what a developer adds by hand after the service was added
        await FsUtilities.updateFile(mockConstants.DOCKER_COMPOSE_YAML, [
            'x-logging: &logging',
            '    driver: json-file',
            '    options:',
            '        max-size: 10m',
            ''
        ], 'prepend');
        await FsUtilities.replaceInFile(mockConstants.DOCKER_COMPOSE_YAML, '    traefik:\n', '    traefik:\n        logging: *logging\n');
        await FsUtilities.replaceInFile(
            mockConstants.DOCKER_COMPOSE_YAML,
            '        image: traefik/whoami:v1.11\n        restart: unless-stopped\n',
            [
                '        image: traefik/whoami:v1.11',
                '        restart: always',
                '        init: true',
                '        cap_drop:',
                '            - ALL',
                '        healthcheck:',
                '            test: ["CMD-SHELL", "wget -q --spider http://localhost/health || exit 1"]',
                '            interval: 10s',
                '            retries: 5',
                '        deploy:',
                '            resources:',
                '                limits:',
                '                    cpus: \'0.5\'',
                '                    memory: 512M',
                ''
            ].join('\n')
        );
        await FsUtilities.replaceInFile(mockConstants.DOCKER_COMPOSE_YAML, 'volumes:\n    letsencrypt:', 'volumes:\n    letsencrypt:\n        driver: local');
        await FsUtilities.updateFile(mockConstants.DOCKER_COMPOSE_YAML, ['', 'networks:', '    backend:', '        internal: true'], 'append');
        const before: ParsedDockerCompose | undefined = YamlUtilities.parse(await FsUtilities.readFile(mockConstants.DOCKER_COMPOSE_YAML));
        expect(before?.services?.['api']['healthcheck']).toEqual({
            test: ['CMD-SHELL', 'wget -q --spider http://localhost/health || exit 1'],
            interval: '10s',
            retries: 5
        });

        // the steps of an mx add that change the compose files
        const admin: ComposeService = { name: 'admin', image: 'traefik/whoami:v1.11' };
        await DockerUtilities.addServiceToCompose(admin, 4000, 4200, true, true, 'admin');
        await DockerUtilities.updateService('api', s => ({ ...s, environment: [{ key: 'NODE_ENV', value: 'production' }] }));
        await DockerUtilities.addVolumeToComposeFiles('admin-data');

        const after: ParsedDockerCompose | undefined = YamlUtilities.parse(await FsUtilities.readFile(mockConstants.DOCKER_COMPOSE_YAML));
        expect(after).toEqual({
            ...before,
            services: {
                ...before?.services,
                api: { ...before?.services?.['api'], environment: { NODE_ENV: 'production' } },
                admin: after?.services?.['admin']
            },
            volumes: { ...before?.volumes, 'admin-data': after?.volumes?.['admin-data'] }
        });
        expect(after?.services?.['admin']).toBeDefined();
        // a volume without options, which yaml reads as null
        expect(after?.volumes).toHaveProperty('admin-data');
    });
});

const mockConstantsWithoutStage: MockConstants = getMockConstants('docker-utilities-without-stage');

describe('DockerUtilities in a workspace without stage', () => {
    beforeEach(async () => {
        await FileMockUtilities.setup(mockConstantsWithoutStage, []);
        await EnvUtilities.init('test.com', undefined, 'user', 'password');
        await DockerUtilities.createComposeFiles(faker.internet.email(), false);
    });

    test('adds a service to every compose file but the one of stage, and calculates its values without stage', async () => {
        const service: ComposeService = { name: 'admin', image: 'traefik/whoami:v1.11' };
        await DockerUtilities.addServiceToCompose(service, 4000, 4200, true, true, 'admin');
        await DockerUtilities.addAllowedHosts(service.name, 'admin');
        await DockerUtilities.addVolumeToComposeFiles('admin-data');

        expect(await FsUtilities.exists(mockConstantsWithoutStage.STAGE_DOCKER_COMPOSE_YAML)).toBe(false);
        for (const composeFile of [mockConstantsWithoutStage.DOCKER_COMPOSE_YAML, mockConstantsWithoutStage.LOCAL_DOCKER_COMPOSE_YAML]) {
            const definition: ComposeDefinition = await DockerUtilities['yamlToComposeDefinition'](composeFile);
            expect(definition.services.find(s => s.name === 'admin')?.environment?.map(e => e.key)).toEqual(['NG_ALLOWED_HOSTS']);
            expect(definition.volumes).toContain('admin-data');
        }

        // the model types neither the compose file of stage nor its variables, so a case for them would not compile
        const model: string = await FsUtilities.readFile(mockConstantsWithoutStage.GLOBAL_ENV_MODEL);
        expect(model).not.toContain(STAGE_DOCKER_COMPOSE_FILE_NAME);
        expect(model).not.toContain(DefaultEnvKeys.STAGE_ROOT_DOMAIN);
        expect(model).not.toContain(DefaultEnvKeys.BASIC_AUTH_USER);
        expect(await EnvUtilities.getEnvVariable(DefaultEnvKeys.baseUrl('admin'), PROD_DOCKER_COMPOSE_FILE_NAME, PathUtilities.resolve('.')))
            .toBe('https://admin.test.com');
    });
});