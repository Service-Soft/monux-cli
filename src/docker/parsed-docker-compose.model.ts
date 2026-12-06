import { OmitStrict } from '../types';
import { ComposeDependencyCondition, ComposeService, ComposeUnknownKeys } from './compose-file.model';

// eslint-disable-next-line jsdoc/require-jsdoc
export type ParsedDockerComposeEnvironment = { [key: string]: string } | string[];

// eslint-disable-next-line jsdoc/require-jsdoc
export type ParsedDockerComposeServiceNetwork = string[] | Record<string, unknown>;

// the short form, the names of the services, waits for them to start
// eslint-disable-next-line jsdoc/require-jsdoc
export type ParsedDockerComposeDependsOn = string[] | Record<string, { condition?: ComposeDependencyCondition }>;

// any other key, such as a "healthcheck", is kept as it is
// eslint-disable-next-line jsdoc/require-jsdoc
export type ParsedDockerComposeService = OmitStrict<
    ComposeService,
    'volumes' | 'environment' | 'networks' | 'ports' | 'envFile' | 'dependsOn' | 'unknownKeys'
> & {
    // eslint-disable-next-line jsdoc/require-jsdoc
    volumes?: string[],
    // eslint-disable-next-line jsdoc/require-jsdoc
    depends_on?: ParsedDockerComposeDependsOn,
    // eslint-disable-next-line jsdoc/require-jsdoc
    env_file?: string[] | string,
    // eslint-disable-next-line jsdoc/require-jsdoc
    environment?: ParsedDockerComposeEnvironment,
    // eslint-disable-next-line jsdoc/require-jsdoc
    networks?: ParsedDockerComposeServiceNetwork,
    // eslint-disable-next-line jsdoc/require-jsdoc
    ports?: string[]
} & ComposeUnknownKeys;

// any other key, such as an extension "x-…", is kept as it is
// eslint-disable-next-line jsdoc/require-jsdoc
export type ParsedDockerCompose = {
    // eslint-disable-next-line jsdoc/require-jsdoc
    version?: string,
    // eslint-disable-next-line jsdoc/require-jsdoc
    services?: {
        [serviceName: string]: ParsedDockerComposeService
    },
    // eslint-disable-next-line jsdoc/require-jsdoc
    volumes?: {
        [volumeName: string]: unknown
    },
    // eslint-disable-next-line jsdoc/require-jsdoc
    networks?: {
        [networkName: string]: unknown
    }
} & ComposeUnknownKeys;