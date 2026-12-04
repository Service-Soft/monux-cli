import { APPS_DIRECTORY_NAME, DEV_DOCKER_COMPOSE_FILE_NAME, LOCAL_DOCKER_COMPOSE_FILE_NAME, PROD_DOCKER_COMPOSE_FILE_NAME, STAGE_DOCKER_COMPOSE_FILE_NAME } from '../../../constants';
import { DbType, DbUtilities } from '../../../db';
import { ComposeService, ComposeServiceEnvironment, DockerComposeFileName, DockerUtilities, TraefikMiddleware } from '../../../docker';
import { DockerTraefikUtilities, TRAEFIK_SECURE_ENTRYPOINT } from '../../../docker/docker-traefik.utilities';
import { CryptoUtilities, PathUtilities, QuestionsFor } from '../../../encapsulation';
import { DefaultEnvKeys, EnvUtilities } from '../../../env';
import { TemplateUtilities } from '../../../templates';
import { OmitStrict } from '../../../types';
import { StringUtilities } from '../../../utilities';
import { AddConfiguration, BaseAddCommand } from '../models';

/**
 * Configuration for adding Nextcloud to the monorepo.
 */
type AddNextcloudConfiguration = AddConfiguration & {
    /**
     * The sub domain Nextcloud is reached under.
     * If nothing is provided, it is reached under the root domain and under the www sub domain.
     */
    subDomain?: string,
    /**
     * The sub domain the signaling server of Talk is reached under, by the browsers and apps of a call and by
     * Nextcloud.
     */
    signalingSubDomain: string
};

/**
 * The database Nextcloud keeps everything in that is not a file, such as its users and shares.
 */
type NextcloudDatabase = {
    /**
     * The compose service of the database.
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

// the high-performance backend of Talk, as Nextcloud All-in-One runs it: the signaling server, a TURN server, NATS and
// the media server Janus in one container. Its tags are the releases of All-in-One, by date, and "latest", which is
// the release All-in-One updates its installations to. This is the one "latest" was when it was pinned; a workspace
// raises it to a newer release by hand
const TALK_IMAGE: string = 'ghcr.io/nextcloud-releases/aio-talk:20261119_161514';

// where Nextcloud listens in its container
const HTTP_PORT: number = 80;

// Nextcloud in development, next to adminer on 8080 and Wordpress on 80
const DEV_PORT: number = 8081;

// where the signaling server listens in its container
const SIGNALING_PORT: number = 8081;

// TURN, udp and tcp, published as it is: traefik routes http by its host only. The media of a call goes through this
// port as well, as TURN relays it to Janus inside the container
const TURN_PORT: number = 3478;

// the private networks docker gives its containers their addresses from, the one of traefik among them. Nextcloud is
// reached through traefik only, so these are the proxies whose forwarded addresses and protocol it believes
const TRUSTED_PROXIES: string = '10.0.0.0/8 172.16.0.0/12 192.168.0.0/16';

// traefik stops reading a request after a minute by default, which an upload outlasts on a slow connection, such as a
// chunk of the desktop client, which sizes its chunks to take about a minute. An hour, for every service of traefik
const TRAEFIK_UPLOAD_COMMANDS: string[] = [
    '--entryPoints.web.transport.respondingTimeouts.readTimeout=3600s',
    `--entryPoints.${TRAEFIK_SECURE_ENTRYPOINT}.transport.respondingTimeouts.readTimeout=3600s`
];

/**
 * The command for adding Nextcloud to the monorepo, with its background jobs, its database, valkey and the
 * high-performance backend of Talk.
 */
export class AddNextcloudCommand extends BaseAddCommand<AddNextcloudConfiguration> {
    protected override readonly configQuestions: QuestionsFor<OmitStrict<AddNextcloudConfiguration, keyof AddConfiguration>> = {
        subDomain: {
            type: 'input',
            name: 'subDomain',
            message: 'Sub domain'
        },
        signalingSubDomain: {
            type: 'input',
            name: 'signalingSubDomain',
            message: 'Sub domain of the signaling server of Talk',
            default: 'signaling',
            validate: (v?: string) => !!v
        }
    };

    protected override async run(): Promise<void> {
        const config: AddNextcloudConfiguration = await this.getConfig();
        const rootDir: string = PathUtilities.resolve('.');
        const database: NextcloudDatabase = await DbUtilities.configureDb(config.name, undefined, rootDir);
        const valKeyServiceName: string = await DbUtilities.configureValKey(rootDir);
        // the image of Nextcloud, with the hook that registers the backend of Talk in it on every start
        await TemplateUtilities.write('nextcloud', PathUtilities.resolve(rootDir, APPS_DIRECTORY_NAME, config.name), {});
        // one after the other, as each of them writes the compose files and the environment
        await this.addEnvironment(config.name);
        await this.addNextcloud(config, database, valKeyServiceName);
        await this.addTalk(config);
        await DockerUtilities.updateService('traefik', traefik => ({
            ...traefik,
            command: [...traefik.command ?? [], ...TRAEFIK_UPLOAD_COMMANDS.filter(c => traefik.command?.includes(c) !== true)]
        }));
    }

    private async addEnvironment(name: string): Promise<void> {
        await EnvUtilities.addStaticVariable({
            key: DefaultEnvKeys.adminUser(name),
            value: 'admin',
            required: true,
            type: 'string'
        }, false);
        await EnvUtilities.addStaticVariable({
            key: DefaultEnvKeys.adminPassword(name),
            value: CryptoUtilities.generatePassword(),
            required: true,
            type: 'string'
        }, false);
        await EnvUtilities.addStaticVariable({
            key: DefaultEnvKeys.trustedProxies(name),
            value: TRUSTED_PROXIES,
            required: true,
            type: 'string'
        }, true);
        await EnvUtilities.addStaticVariable({
            key: DefaultEnvKeys.turnSecret(name),
            value: CryptoUtilities.generatePassword(),
            required: true,
            type: 'string'
        }, false);
        await EnvUtilities.addStaticVariable({
            key: DefaultEnvKeys.signalingSecret(name),
            value: CryptoUtilities.generatePassword(),
            required: true,
            type: 'string'
        }, false);
        await EnvUtilities.addStaticVariable({
            key: DefaultEnvKeys.signalingInternalSecret(name),
            value: CryptoUtilities.generatePassword(),
            required: true,
            type: 'string'
        }, false);
    }

    private async addNextcloud(config: AddNextcloudConfiguration, database: NextcloudDatabase, valKeyServiceName: string): Promise<void> {
        const volume: string = `${StringUtilities.toKebabCase(config.name)}-data`;
        const service: ComposeService = {
            name: config.name,
            build: `./${APPS_DIRECTORY_NAME}/${config.name}`,
            // the code, the configuration, the apps and the files of Nextcloud, where its image keeps them
            volumes: [`${volume}:/var/www/html`],
            environment: [
                ...this.resolveDatabaseEnvironment(database),
                { key: 'NEXTCLOUD_ADMIN_USER', value: `\${${DefaultEnvKeys.adminUser(config.name)}}` },
                { key: 'NEXTCLOUD_ADMIN_PASSWORD', value: `\${${DefaultEnvKeys.adminPassword(config.name)}}` },
                // the file locking and the cache
                { key: 'REDIS_HOST', value: valKeyServiceName },
                { key: 'REDIS_HOST_PASSWORD', value: `\${${DefaultEnvKeys.valKeyPassword(valKeyServiceName)}}` },
                { key: 'TRUSTED_PROXIES', value: `\${${DefaultEnvKeys.trustedProxies(config.name)}}` },
                // uploads of a form up to 16 GB, and requests of any size, such as a file a WebDAV client puts whole.
                // The clients of Nextcloud send a large file in chunks anyway
                { key: 'PHP_UPLOAD_LIMIT', value: '16G' },
                { key: 'APACHE_BODY_LIMIT', value: '0' }
            ]
        };
        // the background jobs, every five minutes, built from the same folder, as they run the code of the same version.
        // The entrypoint of the image installs and upgrades Nextcloud and runs the hooks only for apache, and runs any
        // other command as it is, so the hooks run once, in the service of Nextcloud
        const cron: ComposeService = { ...service, name: `${config.name}-cron`, command: ['/cron.sh'] };

        await DockerUtilities.addServiceToCompose(service, HTTP_PORT, DEV_PORT, true, false, config.subDomain);
        await DockerUtilities.addVolumeToComposeFiles(volume);
        await DockerUtilities.addServiceToCompose(
            {
                ...service,
                ports: [{ external: DEV_PORT, internal: HTTP_PORT }]
            },
            HTTP_PORT,
            DEV_PORT,
            false,
            false,
            undefined,
            DEV_DOCKER_COMPOSE_FILE_NAME
        );
        await DockerUtilities.addServiceToCompose(cron, HTTP_PORT, HTTP_PORT, false, false);
        await DockerUtilities.addServiceToCompose(cron, HTTP_PORT, HTTP_PORT, false, false, undefined, DEV_DOCKER_COMPOSE_FILE_NAME);

        await DockerUtilities.updateService(service.name, (s, fileName) => ({
            ...s,
            environment: [...s.environment ?? [], ...this.resolveHostEnvironment(config, fileName)],
            labels: fileName === DEV_DOCKER_COMPOSE_FILE_NAME
                ? s.labels
                : DockerTraefikUtilities.addMiddlewares(s.labels ?? [], config.name, this.resolveMiddlewares(config.name))
        }));
        await DockerUtilities.updateService(cron.name, (s, fileName) => ({
            ...s,
            environment: [...s.environment ?? [], ...this.resolveHostEnvironment(config, fileName)]
        }));
    }

    private resolveDatabaseEnvironment(database: NextcloudDatabase): ComposeServiceEnvironment {
        const name: string = `\${${DefaultEnvKeys.dbName(database.dbComposeServiceName, database.databaseName)}}`;
        const user: string = `\${${DefaultEnvKeys.dbUser(database.dbComposeServiceName, database.databaseName)}}`;
        const password: string = `\${${DefaultEnvKeys.dbPassword(database.dbComposeServiceName, database.databaseName)}}`;
        switch (database.dbType) {
            case DbType.POSTGRES: {
                return [
                    { key: 'POSTGRES_HOST', value: database.dbComposeServiceName },
                    { key: 'POSTGRES_DB', value: name },
                    { key: 'POSTGRES_USER', value: user },
                    { key: 'POSTGRES_PASSWORD', value: password }
                ];
            }
            case DbType.MARIADB: {
                return [
                    { key: 'MYSQL_HOST', value: database.dbComposeServiceName },
                    { key: 'MYSQL_DATABASE', value: name },
                    { key: 'MYSQL_USER', value: user },
                    { key: 'MYSQL_PASSWORD', value: password }
                ];
            }
        }
    }

    /**
     * Resolves the hosts Nextcloud trusts, and the protocol and url it is reached with behind traefik, which differ
     * between the environments.
     * @param config - The configuration of Nextcloud.
     * @param fileName - The compose file.
     * @returns The environment of Nextcloud for the compose file.
     */
    private resolveHostEnvironment(config: AddNextcloudConfiguration, fileName: DockerComposeFileName): ComposeServiceEnvironment {
        switch (fileName) {
            // Nextcloud takes its trusted domains when it installs, in the environment it first starts in. Dev and local
            // run on the same machine, with the same volume, so both trust the hosts of both. And the name of the service,
            // which the containers of local, like a zibri api, reach it by: localhost and its sub domain of localhost
            // lead to the container itself there
            case DEV_DOCKER_COMPOSE_FILE_NAME:
            case LOCAL_DOCKER_COMPOSE_FILE_NAME: {
                const hosts: string[] = DockerTraefikUtilities.resolveHosts(config.name, LOCAL_DOCKER_COMPOSE_FILE_NAME, config.subDomain);
                const trustedDomains: string = [...new Set(['localhost', ...hosts, config.name])].join(' ');
                return fileName === DEV_DOCKER_COMPOSE_FILE_NAME
                    ? [{ key: 'NEXTCLOUD_TRUSTED_DOMAINS', value: trustedDomains }]
                    : [
                        { key: 'NEXTCLOUD_TRUSTED_DOMAINS', value: trustedDomains },
                        { key: 'OVERWRITEPROTOCOL', value: 'http' },
                        { key: 'OVERWRITECLIURL', value: `http://${hosts[0]}` }
                    ];
            }
            case STAGE_DOCKER_COMPOSE_FILE_NAME:
            case PROD_DOCKER_COMPOSE_FILE_NAME: {
                const hosts: string[] = DockerTraefikUtilities.resolveHosts(config.name, fileName, config.subDomain);
                return [
                    { key: 'NEXTCLOUD_TRUSTED_DOMAINS', value: hosts.join(' ') },
                    { key: 'OVERWRITEPROTOCOL', value: 'https' },
                    { key: 'OVERWRITECLIURL', value: `https://${hosts[0]}` }
                ];
            }
        }
    }

    // no basic auth on stage, unlike the websites and apps: Nextcloud asks for a login of its own, and its apps and the
    // signaling server of Talk need to reach it there
    private resolveMiddlewares(name: string): TraefikMiddleware[] {
        // calendar and contacts clients look for the DAV endpoint of Nextcloud at these paths of its host
        const dav: TraefikMiddleware = {
            name: `${StringUtilities.toSnakeCase(name)}_dav`,
            options: [
                'redirectregex.regex=^(https?)://([^/]+)/\\.well-known/(card|cal)dav',
                'redirectregex.replacement=$${1}://$${2}/remote.php/dav',
                'redirectregex.permanent=true'
            ]
        };
        return [dav];
    }

    private async addTalk(config: AddNextcloudConfiguration): Promise<void> {
        const name: string = `${config.name}-talk`;
        await EnvUtilities.addStaticVariable({
            key: DefaultEnvKeys.subDomain(name),
            value: config.signalingSubDomain,
            required: true,
            type: 'string'
        }, true);
        // on stage and in production only. The signaling server takes only a Nextcloud reached with https, which dev and
        // local are not. Stage runs on a server of its own, so its TURN takes the same port as the one of production
        const composeFileNames: DockerComposeFileName[] = (await DockerUtilities.resolveComposeFileNames())
            .filter(f => f === STAGE_DOCKER_COMPOSE_FILE_NAME || f === PROD_DOCKER_COMPOSE_FILE_NAME);
        await Promise.all(composeFileNames
            .map(async f => await DockerUtilities.addServiceToComposeFile(this.resolveTalkService(config, name, f), f)));
        // Nextcloud registers the backend in Talk when it starts, once the backend runs
        await DockerUtilities.updateService(config.name, (s, fileName) => composeFileNames.includes(fileName)
            ? {
                ...s,
                environment: [...s.environment ?? [], ...this.resolveTalkEnvironment(config, name, fileName)],
                dependsOn: [...s.dependsOn ?? [], { service: name, condition: 'service_healthy' }]
            }
            : s);
    }

    /**
     * Resolves what the hook in the folder of Nextcloud registers in Talk: the signaling server, and the TURN server,
     * which answers STUN as well, with their secrets.
     * @param config - The configuration of Nextcloud.
     * @param name - The name of the service of the backend of Talk.
     * @param fileName - The compose file.
     * @returns The environment of Nextcloud for the compose file.
     */
    private resolveTalkEnvironment(
        config: AddNextcloudConfiguration,
        name: string,
        fileName: DockerComposeFileName
    ): ComposeServiceEnvironment {
        const signalingHost: string = DockerTraefikUtilities.resolveHosts(name, fileName, config.signalingSubDomain)[0];
        // TURN takes its port on the server itself, which the domain of Nextcloud points to
        const turnHost: string = DockerTraefikUtilities.resolveHosts(config.name, fileName, config.subDomain)[0];
        return [
            { key: 'TALK_SIGNALING_SERVER', value: `https://${signalingHost}` },
            { key: 'TALK_SIGNALING_SECRET', value: `\${${DefaultEnvKeys.signalingSecret(config.name)}}` },
            { key: 'TALK_TURN_SERVER', value: `${turnHost}:${TURN_PORT}` },
            { key: 'TALK_TURN_SECRET', value: `\${${DefaultEnvKeys.turnSecret(config.name)}}` }
        ];
    }

    private resolveTalkService(config: AddNextcloudConfiguration, name: string, fileName: DockerComposeFileName): ComposeService {
        return {
            name,
            image: TALK_IMAGE,
            ports: [
                { external: TURN_PORT, internal: TURN_PORT },
                { external: TURN_PORT, internal: TURN_PORT, protocol: 'udp' }
            ],
            environment: [
                // the signaling server reaches Nextcloud with https on this domain, and accepts the calls of no other
                { key: 'NC_DOMAIN', value: DockerTraefikUtilities.resolveHosts(config.name, fileName, config.subDomain)[0] },
                // the host the TURN server looks its own address up with, as All-in-One sets it
                { key: 'TALK_HOST', value: name },
                { key: 'TALK_PORT', value: String(TURN_PORT) },
                { key: 'TURN_SECRET', value: `\${${DefaultEnvKeys.turnSecret(config.name)}}` },
                { key: 'SIGNALING_SECRET', value: `\${${DefaultEnvKeys.signalingSecret(config.name)}}` },
                { key: 'INTERNAL_SECRET', value: `\${${DefaultEnvKeys.signalingInternalSecret(config.name)}}` }
            ],
            labels: DockerTraefikUtilities.getTraefikLabels(name, SIGNALING_PORT, fileName, config.signalingSubDomain, false)
        };
    }
}