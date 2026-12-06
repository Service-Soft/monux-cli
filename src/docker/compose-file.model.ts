import { KeyValue } from '../types';

/**
 * Definition of a complete docker compose file.
 */
export type ComposeDefinition = {
    /**
     * The services of the docker compose file.
     */
    services: ComposeService[],
    /**
     * Any specific volumes for eg. The database.
     */
    volumes: string[],
    /**
     * Any specific networks.
     */
    networks: string[],
    /**
     * The keys of the file that are not modeled here, such as an extension "x-…", as they are in the file.
     */
    unknownKeys?: ComposeUnknownKeys,
    /**
     * The keys of each volume, such as its "driver", by the name of the volume, as they are in the file.
     */
    unknownVolumeKeys?: Record<string, ComposeUnknownKeys>,
    /**
     * The keys of each network, such as its "driver", by the name of the network, as they are in the file.
     */
    unknownNetworkKeys?: Record<string, ComposeUnknownKeys>
};

/**
 * Keys of a docker compose file that are not modeled, such as the "healthcheck" of a service, with their values.
 */
export type ComposeUnknownKeys = Record<string, unknown>;

/**
 * Definition for a service in a docker compose file.
 */
export type ComposeService = {
    /**
     * The name of the service.
     */
    name: string,
    /**
     * The command options for the service.
     */
    command?: string[],
    /**
     * The ports definition of the service.
     */
    ports?: ComposePort[],
    /**
     * The volumes that are used by the service.
     */
    volumes?: string[],
    /**
     * The image that the service is build upon.
     * See "build" if you don't depend on an image.
     */
    image?: string,
    /**
     * The docker build file that is used to build an image of the service.
     * See "image" if you want to use a preexisting image.
     */
    build?: ComposeBuild,
    /**
     * The services this one waits for before it starts, as "depends_on" in the compose file.
     */
    dependsOn?: ComposeDependency[],
    /**
     * The networks that the service uses.
     */
    networks?: string[],
    /**
     * Environment variables to be used by the service.
     */
    environment?: ComposeServiceEnvironment,
    /**
     * Files of environment variables to be used by the service, as "env_file" in the compose file.
     * Relative to the root of the workspace.
     */
    envFile?: string[],
    /**
     * The entrypoint to use by the service.
     */
    entrypoint?: string[],
    /**
     * The labels to use on the service.
     */
    labels?: string[],
    /**
     * The keys of the service that are not modeled here, such as its "healthcheck" or "restart", as they are in the file.
     * Without "restart", the service restarts unless it was stopped.
     */
    unknownKeys?: ComposeUnknownKeys
};

/**
 * Definition of a port from a docker compose service.
 */
export type ComposePort = number | {
    /**
     * The internal port.
     */
    internal: number,
    /**
     * The exposed, external port.
     */
    external: number,
    /**
     * The protocol of the port. Tcp when not given.
     */
    protocol?: 'tcp' | 'udp'
};

/**
 * What a service waits for of another one before it starts: that it started, that its healthcheck passes, or that it
 * ran to its end without an error.
 */
export type ComposeDependencyCondition = 'service_started' | 'service_healthy' | 'service_completed_successfully';

/**
 * A service another one waits for before it starts.
 */
export type ComposeDependency = {
    /**
     * The name of the service waited for.
     */
    service: string,
    /**
     * What is waited for.
     */
    condition: ComposeDependencyCondition
};

/**
 * Type of a docker services environment variables.
 */
export type ComposeServiceEnvironment = KeyValue<string>[];

/**
 * Definition for a docker services "build" variable.
 * Can either be a relative path to a folder with a Dockerfile, or an object for more fine grained configuration.
 */
export type ComposeBuild = string | {
    /**
     * The dockerfile to use for the build.
     */
    dockerfile: string,
    /**
     * The context to provide when building from the dockerfile.
     */
    context: string
};