import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';

import { FileMockUtilities, getMockConstants, inquireMock, MAX_DOCKER_TIME, MockConstants, RunningWorkspaceUtilities, ServiceRequest, ServiceResponse } from '../../../__testing__';
import { DEV_DOCKER_COMPOSE_FILE_NAME, LOCAL_DOCKER_COMPOSE_FILE_NAME } from '../../../constants';
import { DbType } from '../../../db';
import { ComposeDefinition, ComposeService, ComposeServiceEnvironment, DockerUtilities } from '../../../docker';
import { FsUtilities, InquirerUtilities, Path, PathUtilities } from '../../../encapsulation';
import { DefaultEnvKeys, EnvUtilities } from '../../../env';
import { AddType } from '../models';
import { AddNextcloudCommand } from './add-nextcloud.command';

const mockConstants: MockConstants = getMockConstants('add-nextcloud-command');

// the status page of Nextcloud in development, on its port of this machine
const STATUS: ServiceRequest = { host: 'localhost', path: '/status.php', port: 8081 };

/**
 * Finds a service of a compose file of the test workspace.
 * @param composePath - The compose file.
 * @param name - The name of the service.
 * @returns The service, as Monux reads it.
 */
async function findService(composePath: Path, name: string): Promise<ComposeService | undefined> {
    const definition: ComposeDefinition = await DockerUtilities['yamlToComposeDefinition'](composePath);
    return definition.services.find(s => s.name === name);
}

/**
 * Runs a command of occ in Nextcloud in development, as the user of Nextcloud, which occ requires.
 * @param command - The command of occ, with its arguments.
 * @returns What it printed.
 */
async function resolveOccOutput(command: string): Promise<string> {
    return await RunningWorkspaceUtilities.execInService(
        DEV_DOCKER_COMPOSE_FILE_NAME,
        'cloud',
        `su -s /bin/sh www-data -c 'php /var/www/html/occ ${command}'`
    );
}

/**
 * Whether Nextcloud answers on its status page that it is installed.
 * @param response - The answer of the status page.
 * @returns True once it is installed.
 */
function isInstalled(response: ServiceResponse): boolean {
    return response.status === 200 && response.body.includes('"installed":true');
}

describe('AddNextcloudCommand', () => {
    beforeEach(async () => {
        await FileMockUtilities.setup(mockConstants);
        InquirerUtilities['inquire'] = jest.fn(inquireMock({
            subDomain: 'cloud',
            signalingSubDomain: 'signaling',
            dbComposeService: 'NEW',
            databaseName: 'cloud',
            dbType: DbType.POSTGRES,
            dbComposeServiceName: 'db',
            valKeyComposeServiceName: 'valkey'
        }));
        await new AddNextcloudCommand({ name: 'cloud', type: AddType.NEXTCLOUD }).add();
    });

    test('adds Nextcloud with the hook that registers Talk, its background jobs, valkey and the high-performance backend of Talk, with their values in the environment', async () => {
        // the official image with the hook that registers the backend of Talk, built from its folder in the workspace
        const dockerfile: string = await FsUtilities.readFile(PathUtilities.resolve(mockConstants.APPS_DIR, 'cloud', 'Dockerfile'));
        expect(dockerfile).toContain('FROM nextcloud:35-apache\n');
        expect(dockerfile).toContain('COPY --chmod=755 hooks/ /docker-entrypoint-hooks.d/\n');
        const hook: string = await FsUtilities.readFile(PathUtilities.resolve(mockConstants.APPS_DIR, 'cloud', 'hooks', 'before-starting', 'talk.sh'));
        expect(hook.startsWith('#!/bin/sh\n')).toBe(true);
        expect(hook).toContain('occ app:enable spreed');
        expect(hook).toContain('occ talk:turn:add turn "$TALK_TURN_SERVER" udp,tcp --secret="$TALK_TURN_SECRET"');
        expect(hook).toContain('occ talk:stun:add "$TALK_TURN_SERVER"');
        expect(hook).toContain('occ talk:signaling:add "$TALK_SIGNALING_SERVER" "$TALK_SIGNALING_SECRET" --verify');

        const nextcloud: ComposeService | undefined = await findService(mockConstants.DOCKER_COMPOSE_YAML, 'cloud');
        expect(nextcloud?.build).toBe('./apps/cloud');
        expect(nextcloud?.image).toBeUndefined();
        expect(nextcloud?.volumes).toEqual(['cloud-data:/var/www/html']);
        expect(nextcloud?.environment).toEqual(expect.arrayContaining([
            { key: 'POSTGRES_HOST', value: 'db' },
            { key: 'POSTGRES_DB', value: '${db_cloud_database}' },
            { key: 'POSTGRES_USER', value: '${db_cloud_db_user}' },
            { key: 'POSTGRES_PASSWORD', value: '${db_cloud_db_password}' },
            { key: 'NEXTCLOUD_ADMIN_USER', value: '${cloud_admin_user}' },
            { key: 'NEXTCLOUD_ADMIN_PASSWORD', value: '${cloud_admin_password}' },
            { key: 'REDIS_HOST', value: 'valkey' },
            { key: 'REDIS_HOST_PASSWORD', value: '${valkey_valkey_password}' },
            { key: 'TRUSTED_PROXIES', value: '${cloud_trusted_proxies}' },
            { key: 'NEXTCLOUD_TRUSTED_DOMAINS', value: '${cloud_sub_domain}.${prod_root_domain}' },
            { key: 'OVERWRITEPROTOCOL', value: 'https' },
            { key: 'OVERWRITECLIURL', value: 'https://${cloud_sub_domain}.${prod_root_domain}' }
        ]));
        // what the hook registers in Talk, once the backend runs
        const talkEnvironment: ComposeServiceEnvironment = [
            { key: 'TALK_SIGNALING_SERVER', value: 'https://${cloud_talk_sub_domain}.${prod_root_domain}' },
            { key: 'TALK_SIGNALING_SECRET', value: '${cloud_signaling_secret}' },
            { key: 'TALK_TURN_SERVER', value: '${cloud_sub_domain}.${prod_root_domain}:3478' },
            { key: 'TALK_TURN_SECRET', value: '${cloud_turn_secret}' }
        ];
        expect(nextcloud?.environment).toEqual(expect.arrayContaining(talkEnvironment));
        expect(nextcloud?.dependsOn).toEqual([{ service: 'cloud-talk', condition: 'service_healthy' }]);
        // calendars and contacts find the DAV endpoint behind traefik
        expect(nextcloud?.labels).toEqual(expect.arrayContaining([
            'traefik.http.middlewares.cloud_dav.redirectregex.regex=^(https?)://([^/]+)/\\.well-known/(card|cal)dav',
            'traefik.http.middlewares.cloud_dav.redirectregex.replacement=$${1}://$${2}/remote.php/dav',
            'traefik.http.middlewares.cloud_dav.redirectregex.permanent=true',
            'traefik.http.routers.cloud.rule=Host(`${cloud_sub_domain}.${prod_root_domain}`)',
            'traefik.http.routers.cloud.middlewares=compression,cloud_dav'
        ]));
        const prodContent: string = await FsUtilities.readFile(mockConstants.DOCKER_COMPOSE_YAML);
        expect(prodContent).toContain('            PHP_UPLOAD_LIMIT: 16G');
        expect(prodContent).toContain('            APACHE_BODY_LIMIT: 0');
        expect(prodContent).toContain('            - --entryPoints.websecure.transport.respondingTimeouts.readTimeout=3600s');
        expect(prodContent).toContain('        build: ./apps/cloud\n        restart: unless-stopped\n        depends_on:\n            cloud-talk:\n                condition: service_healthy\n');

        // the background jobs, from the same image and with the same environment, but the one of the hook
        const cron: ComposeService | undefined = await findService(mockConstants.DOCKER_COMPOSE_YAML, 'cloud-cron');
        expect(cron?.build).toBe('./apps/cloud');
        expect(cron?.command).toEqual(['/cron.sh']);
        expect(cron?.environment).toEqual(nextcloud?.environment?.filter(e => !e.key.startsWith('TALK_')));
        expect(cron?.dependsOn).toBeUndefined();
        expect(cron?.labels).toBeUndefined();

        // the signaling server on its own sub domain behind traefik, and TURN on its port of the server, tcp and udp
        const talk: ComposeService | undefined = await findService(mockConstants.DOCKER_COMPOSE_YAML, 'cloud-talk');
        expect(talk?.image).toBe('ghcr.io/nextcloud-releases/aio-talk:20261119_161514');
        expect(talk?.ports).toEqual([{ external: 3478, internal: 3478 }, { external: 3478, internal: 3478, protocol: 'udp' }]);
        expect(prodContent).toContain('            - 3478:3478/udp');
        expect(talk?.environment).toEqual(expect.arrayContaining([
            { key: 'NC_DOMAIN', value: '${cloud_sub_domain}.${prod_root_domain}' },
            { key: 'TALK_HOST', value: 'cloud-talk' },
            { key: 'TURN_SECRET', value: '${cloud_turn_secret}' },
            { key: 'SIGNALING_SECRET', value: '${cloud_signaling_secret}' },
            { key: 'INTERNAL_SECRET', value: '${cloud_signaling_internal_secret}' }
        ]));
        expect(prodContent).toContain('            TALK_PORT: 3478');
        expect(talk?.labels).toEqual(expect.arrayContaining([
            'traefik.http.routers.cloud_talk.rule=Host(`${cloud_talk_sub_domain}.${prod_root_domain}`)',
            'traefik.http.services.cloud_talk.loadbalancer.server.port=8081'
        ]));

        const valKey: ComposeService | undefined = await findService(mockConstants.DOCKER_COMPOSE_YAML, 'valkey');
        expect(valKey?.image).toBe('valkey/valkey:8');
        expect(valKey?.volumes).toEqual(['valkey-data:/data']);
        expect(prodContent).toContain('volumes:\n    letsencrypt:\n    db-data:\n    valkey-data:\n    cloud-data:');

        // in development on a port of its own, without traefik and Talk, trusting the hosts of local as well
        const devNextcloud: ComposeService | undefined = await findService(mockConstants.DEV_DOCKER_COMPOSE_YAML, 'cloud');
        expect(devNextcloud?.ports).toEqual([{ external: 8081, internal: 80 }]);
        expect(devNextcloud?.environment).toEqual(expect.arrayContaining([{ key: 'NEXTCLOUD_TRUSTED_DOMAINS', value: 'localhost ${cloud_sub_domain}.localhost cloud' }]));
        // where the hook leaves the servers of Talk as they are
        expect(devNextcloud?.build).toBe('./apps/cloud');
        expect(devNextcloud?.environment?.filter(e => e.key.startsWith('TALK_'))).toEqual([]);
        expect(devNextcloud?.dependsOn).toBeUndefined();
        expect((await findService(mockConstants.DEV_DOCKER_COMPOSE_YAML, 'cloud-cron'))?.build).toBe('./apps/cloud');
        expect(await findService(mockConstants.DEV_DOCKER_COMPOSE_YAML, 'cloud-talk')).toBeUndefined();
        expect((await findService(mockConstants.DEV_DOCKER_COMPOSE_YAML, 'valkey'))?.ports).toEqual([{ external: 6379, internal: 6379 }]);

        const localNextcloud: ComposeService | undefined = await findService(mockConstants.LOCAL_DOCKER_COMPOSE_YAML, 'cloud');
        expect(localNextcloud?.environment).toEqual(expect.arrayContaining([
            { key: 'NEXTCLOUD_TRUSTED_DOMAINS', value: 'localhost ${cloud_sub_domain}.localhost cloud' },
            { key: 'OVERWRITEPROTOCOL', value: 'http' },
            { key: 'OVERWRITECLIURL', value: 'http://${cloud_sub_domain}.localhost' }
        ]));
        expect(localNextcloud?.labels).toContain('traefik.http.routers.cloud.middlewares=compression,cloud_dav');
        // Talk takes only a Nextcloud reached with https, which local is not
        expect(await findService(mockConstants.LOCAL_DOCKER_COMPOSE_YAML, 'cloud-talk')).toBeUndefined();
        expect(localNextcloud?.environment?.filter(e => e.key.startsWith('TALK_'))).toEqual([]);
        expect(localNextcloud?.dependsOn).toBeUndefined();

        // on stage without basic auth, as Nextcloud asks for a login of its own
        const stageNextcloud: ComposeService | undefined = await findService(mockConstants.STAGE_DOCKER_COMPOSE_YAML, 'cloud');
        expect(stageNextcloud?.labels).toContain('traefik.http.routers.cloud.middlewares=compression,cloud_dav');
        expect(stageNextcloud?.labels?.filter(l => l.includes('basicauth'))).toEqual([]);
        expect(stageNextcloud?.environment).toEqual(expect.arrayContaining([
            { key: 'NEXTCLOUD_TRUSTED_DOMAINS', value: '${cloud_sub_domain}.${stage_root_domain}' },
            { key: 'TALK_SIGNALING_SERVER', value: 'https://${cloud_talk_sub_domain}.${stage_root_domain}' },
            { key: 'TALK_SIGNALING_SECRET', value: '${cloud_signaling_secret}' },
            { key: 'TALK_TURN_SERVER', value: '${cloud_sub_domain}.${stage_root_domain}:3478' },
            { key: 'TALK_TURN_SECRET', value: '${cloud_turn_secret}' }
        ]));
        expect(stageNextcloud?.dependsOn).toEqual([{ service: 'cloud-talk', condition: 'service_healthy' }]);
        // and with Talk, its signaling server on the root domain of stage and its TURN on the port of the stage server
        const stageTalk: ComposeService | undefined = await findService(mockConstants.STAGE_DOCKER_COMPOSE_YAML, 'cloud-talk');
        expect(stageTalk?.image).toBe(talk?.image);
        expect(stageTalk?.ports).toEqual(talk?.ports);
        expect(stageTalk?.environment).toEqual(expect.arrayContaining([
            { key: 'NC_DOMAIN', value: '${cloud_sub_domain}.${stage_root_domain}' },
            { key: 'TALK_HOST', value: 'cloud-talk' },
            { key: 'TURN_SECRET', value: '${cloud_turn_secret}' },
            { key: 'SIGNALING_SECRET', value: '${cloud_signaling_secret}' },
            { key: 'INTERNAL_SECRET', value: '${cloud_signaling_internal_secret}' }
        ]));
        expect(stageTalk?.labels).toEqual(expect.arrayContaining([
            'traefik.http.routers.cloud_talk.rule=Host(`${cloud_talk_sub_domain}.${stage_root_domain}`)',
            'traefik.http.routers.cloud_talk.entrypoints=websecure',
            'traefik.http.routers.cloud_talk.tls.certresolver=sslresolver',
            'traefik.http.services.cloud_talk.loadbalancer.server.port=8081',
            'traefik.http.routers.cloud_talk.middlewares=compression'
        ]));

        const env: string = await FsUtilities.readFile(mockConstants.ENV);
        expect(env).toContain('cloud_admin_user=admin');
        expect(env).toMatch(/cloud_admin_password=\S{32}/);
        expect(env).toMatch(/cloud_turn_secret=\S{32}/);
        expect(env).toMatch(/cloud_signaling_secret=\S{32}/);
        expect(env).toMatch(/cloud_signaling_internal_secret=\S{32}/);
        expect(env).toMatch(/valkey_valkey_password=\S{32}/);
        const publicEnv: string = await FsUtilities.readFile(mockConstants.ENV_PUBLIC);
        expect(publicEnv).toContain('cloud_trusted_proxies=10.0.0.0/8 172.16.0.0/12 192.168.0.0/16');
        expect(publicEnv).toContain('cloud_sub_domain=cloud');
        expect(publicEnv).toContain('cloud_port=8081');
        expect(publicEnv).toContain('cloud_talk_sub_domain=signaling');
        const model: string = await FsUtilities.readFile(mockConstants.GLOBAL_ENV_MODEL);
        for (const key of [
            'cloud_admin_user',
            'cloud_admin_password',
            'cloud_trusted_proxies',
            'cloud_turn_secret',
            'cloud_signaling_secret',
            'cloud_signaling_internal_secret',
            'cloud_talk_sub_domain',
            'valkey_valkey_password',
            'valkey_valkey_host',
            'cloud_base_url'
        ]) {
            expect(model).toContain(`${key}: string`);
        }
        // what mx up checks first, then the environment files of the apps, of which Nextcloud in apps/cloud has none
        expect(await EnvUtilities.validate(PathUtilities.resolve('.'), DEV_DOCKER_COMPOSE_FILE_NAME)).toEqual([]);
        await EnvUtilities.buildEnvironmentFiles(DEV_DOCKER_COMPOSE_FILE_NAME, PathUtilities.resolve('.'));
        expect(await FsUtilities.exists(PathUtilities.resolve(mockConstants.APPS_DIR, 'cloud', 'src'))).toBe(false);
    });

    test('starts Nextcloud in development, installed, and keeps a file uploaded before over a restart', async () => {
        const password: string = await EnvUtilities.getEnvVariable<string>(
            DefaultEnvKeys.adminPassword('cloud'),
            DEV_DOCKER_COMPOSE_FILE_NAME,
            PathUtilities.resolve('.')
        );
        const file: ServiceRequest = { ...STATUS, path: '/remote.php/dav/files/admin/kept.txt', auth: { user: 'admin', password } };
        try {
            await RunningWorkspaceUtilities.up(DEV_DOCKER_COMPOSE_FILE_NAME);
            // installed on its first start, with its database and the administrator of the .env
            await RunningWorkspaceUtilities.waitFor(STATUS, isInstalled);
            // and with Talk, by the hook before Nextcloud answered, which registered no backend in development
            expect((await resolveOccOutput('config:app:get spreed enabled')).trim()).toBe('yes');
            expect((await resolveOccOutput('talk:signaling:list --output=json')).trim()).toBe('[]');
            // uploaded the way a WebDAV client does it
            expect((await RunningWorkspaceUtilities.request({ ...file, content: 'kept' })).status).toBe(201);

            await RunningWorkspaceUtilities.down(DEV_DOCKER_COMPOSE_FILE_NAME, false);
            await RunningWorkspaceUtilities.up(DEV_DOCKER_COMPOSE_FILE_NAME);

            await RunningWorkspaceUtilities.waitFor(STATUS, isInstalled);
            const download: ServiceResponse = await RunningWorkspaceUtilities.request(file);
            expect(download.status).toBe(200);
            expect(download.body).toBe('kept');
        }
        finally {
            await RunningWorkspaceUtilities.down(DEV_DOCKER_COMPOSE_FILE_NAME, true);
        }
        // started twice
    }, MAX_DOCKER_TIME * 2);

    test('redirects calendars and contacts to its DAV endpoint behind traefik', async () => {
        try {
            await RunningWorkspaceUtilities.up(LOCAL_DOCKER_COMPOSE_FILE_NAME);
            // traefik answers it, once the container of Nextcloud runs
            const calDav: ServiceResponse = await RunningWorkspaceUtilities.waitFor(
                { host: 'cloud.localhost', path: '/.well-known/caldav', port: 80 },
                response => response.status === 301
            );
            expect(calDav.location).toBe('http://cloud.localhost/remote.php/dav');
            const cardDav: ServiceResponse = await RunningWorkspaceUtilities.request(
                { host: 'cloud.localhost', path: '/.well-known/carddav', port: 80 }
            );
            expect(cardDav.status).toBe(301);
            expect(cardDav.location).toBe('http://cloud.localhost/remote.php/dav');
        }
        finally {
            await RunningWorkspaceUtilities.down(LOCAL_DOCKER_COMPOSE_FILE_NAME, true);
        }
    }, MAX_DOCKER_TIME);

    afterEach(() => {
        jest.restoreAllMocks();
    });
});