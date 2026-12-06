/**
 * A middleware of traefik, which the router of a service runs a request through before the service gets it.
 */
export type TraefikMiddleware = {
    /**
     * The name of the middleware, unique in the workspace, as traefik knows every middleware of every service.
     */
    name: string,
    /**
     * What the middleware does, as the part of its labels after "traefik.http.middlewares.<name>.", such as
     * "redirectregex.permanent=true".
     */
    options: string[]
};