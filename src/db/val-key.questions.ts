import { QuestionsFor } from '../encapsulation';

/**
 * Configuration of the valkey service a project uses.
 */
export type ValKeyConfig = {
    /**
     * The name of the docker valkey service.
     */
    valKeyComposeServiceName: string
};

/**
 * Questions for getting the name of a new valkey service.
 */
export const valKeyConfigQuestions: QuestionsFor<ValKeyConfig> = {
    valKeyComposeServiceName: {
        type: 'input',
        name: 'valKeyComposeServiceName',
        message: 'Valkey compose service name',
        validate: (v?: string) => !!v,
        default: 'valkey'
    }
};