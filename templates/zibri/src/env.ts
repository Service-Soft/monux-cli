import { AppPage } from '{{=contractPackage}}';
import { ZibriEnvironment } from 'zibri';

import { environment } from './environment/environment';

/**
 * The database this application stores everything in.
 */
export type DbEnv = {
    /**
     * The host of the database.
     */
    readonly host: string,
    /**
     * The port of the database.
     */
    readonly port: number,
    /**
     * The user the application connects with.
     */
    readonly username: string,
    /**
     * The password of that user.
     */
    readonly password: string,
    /**
     * The name of the database.
     */
    readonly database: string,
    /**
     * Whether the connection to the database is encrypted.
     */
    readonly ssl: boolean
};

/**
 * The secrets access and refresh tokens are signed and verified with.
 */
export type JwtEnv = {
    /**
     * Signs and verifies access tokens.
     */
    readonly accessSecret: string,
    /**
     * Signs and verifies refresh tokens.
     */
    readonly refreshSecret: string
};

/**
 * The first user, created on startup while the database holds none.
 */
export type DefaultAdminEnv = {
    /**
     * The email of the first user.
     */
    readonly email: string,
    /**
     * The password of the first user.
     */
    readonly password: string
};

/**
 * The mail server outgoing email is sent through.
 */
export type SmtpEnv = {
    /**
     * The host of the mail server.
     */
    readonly host: string,
    /**
     * The port of the mail server.
     */
    readonly port: number,
    /**
     * The user the application logs in with, or an empty string.
     */
    readonly user: string,
    /**
     * The password of that user, or an empty string.
     */
    readonly password: string
};

/**
 * Every value this application reads.
 */
export type Env = {
    /**
     * Where the application runs.
     */
    readonly environment: ZibriEnvironment,
    /**
     * Where the application listens.
     */
    readonly port: number,
    /**
     * The url the application hands out in links it generates.
     */
    readonly baseUrl: string,
    /**
     * The database.
     */
    readonly db: DbEnv,
    /**
     * The token secrets.
     */
    readonly jwt: JwtEnv,
    /**
     * Encrypts every encrypted column.
     */
    readonly masterKey: string,
    /**
     * The first user.
     */
    readonly defaultAdmin: DefaultAdminEnv,
    /**
     * Where a password reset link points.
     */
    readonly confirmPasswordResetUrl: string,
    /**
     * Where the link of an invitation points.
     */
    readonly acceptInvitationUrl: string,
    /**
     * The mail server.
     */
    readonly smtp: SmtpEnv,
    /**
     * The sender of the mails, or an empty string.
     */
    readonly emailDefaultSender: string
};

/**
 * Every value this application reads, by what it is for.
 *
 * They come from the environment of the workspace: the .env and .env.public at its root, typed by its
 * global-environment.model.ts and narrowed to what this api declares in environment/environment.model.ts. "mx prepare"
 * writes them next to this project for the environment it runs in.
 *
 * A value of your own gets a property in Env and a value here, read from environment.
 */
export const env: Env = {
    environment: environment.env === 'dev' ? 'development' : 'production',
    // inside a container every api listens on 3000, which traefik forwards to
    port: environment.env === 'dev' ? environment.{{=prefix}}_port : 3000,
    baseUrl: environment.{{=prefix}}_base_url,
    db: {
        host: environment.{{=dbHostKey}},
        port: 5432,
        username: environment.{{=dbUserKey}},
        password: environment.{{=dbPasswordKey}},
        database: environment.{{=dbNameKey}},
        // the database is reached inside the network of docker compose, or on the machine of the developer
        ssl: false
    },
    jwt: {
        accessSecret: environment.{{=prefix}}_jwt_access_secret,
        refreshSecret: environment.{{=prefix}}_jwt_refresh_secret
    },
    masterKey: environment.{{=prefix}}_master_key,
    defaultAdmin: {
        email: environment.{{=prefix}}_default_user_email,
        password: environment.{{=prefix}}_default_user_password
    },
    // the pages of an app that set a new password and accept an invitation, which the mails link to. "mx add" points
    // them at the app it adds for this api. Until then they are urls of the api, which has no such pages
    confirmPasswordResetUrl: `${environment.{{=prefix}}_base_url}/${AppPage.CONFIRM_PASSWORD_RESET}`,
    acceptInvitationUrl: `${environment.{{=prefix}}_base_url}/${AppPage.ACCEPT_INVITATION}`,
    // read when a mail is sent, so the api starts without a mail server where it only logs its mails, see SENDS_MAILS
    smtp: {
        get host(): string {
            return resolveMailServerValue('webserver_mail_host', environment.webserver_mail_host);
        },
        get port(): number {
            return resolveMailServerValue('webserver_mail_port', environment.webserver_mail_port);
        },
        user: environment.webserver_mail_user ?? '',
        password: environment.webserver_mail_password ?? ''
    },
    emailDefaultSender: environment.webserver_mail_user ?? ''
};

/**
 * Whether the api sends its mails, which it does where it is deployed. On the machine of a developer, in development
 * and from the images of the local compose file, it logs them instead: no mail server is there, and their links lead
 * to localhost.
 */
export const SENDS_MAILS: boolean = environment.env === 'stage' || environment.env === 'prod';

/**
 * Whether the WebDAV connections of tenants may reach a server on this machine or a private network, and one over plain
 * http, like the Nextcloud of the workspace on localhost. Only on the machine of a developer, in development and from
 * the images of the local compose file: where the api is deployed, a tenant could reach the network it runs in.
 */
export const ALLOWS_PRIVATE_NETWORKS: boolean = environment.env === 'dev' || environment.env === 'local';

/**
 * Reads a value of the mail server, which the workspace may leave unset where the api only logs its mails.
 * @param key - The name of the value in the .env of the workspace.
 * @param value - The value.
 * @returns The value.
 * @throws When it is unset, naming it.
 */
function resolveMailServerValue<T extends string | number>(key: string, value: T | undefined): T {
    if (value == undefined || value === '') {
        throw new Error(`The value "${key}" is not set. Set it in the .env of the workspace and run "mx prepare".`);
    }
    return value;
}
