import { QuestionsFor } from '../../encapsulation';
import { OmitStrict } from '../../types';

/**
 * Configuration for initializing a monorepo.
 */
export type InitConfiguration = {
    /**
     * The root domain to use in production.
     */
    prodRootDomain: string,
    /**
     * The root domain to use on stage. Undefined for a workspace without a stage environment.
     */
    stageRootDomain: string | undefined,
    /**
     * The email of the user.
     * Is needed for lets encrypt configuration.
     */
    email: string,
    /**
     * Whether or not to setup github actions.
     */
    setupGithubActions: boolean
};

/**
 * The answers to the questions of "mx init", after which it asks for the root domain of stage, when there is one.
 */
export type InitAnswers = OmitStrict<InitConfiguration, 'stageRootDomain'> & {
    /**
     * Whether the workspace has a stage environment.
     */
    hasStage: boolean
};

/**
 * Questions for getting the init configuration.
 */
export const initConfigQuestions: QuestionsFor<InitAnswers> = {
    prodRootDomain: {
        type: 'input',
        name: 'prodRootDomain',
        message: 'prod root domain (eg. "test.com")',
        validate: (v?: string) => !!v
    },
    email: {
        type: 'input',
        name: 'email',
        message: 'E-Mail (needed for ssl certificates)',
        validate: (v?: string) => !!v
    },
    setupGithubActions: {
        type: 'select',
        name: 'setupGithubActions',
        message: 'Setup Github Actions?',
        choices: [{ value: true, name: 'Yes' }, { value: false, name: 'No' }],
        default: true
    },
    hasStage: {
        type: 'confirm',
        name: 'hasStage',
        message: 'Stage environment, on a server of its own',
        default: true
    }
};

/**
 * The question for the root domain of stage, asked only for a workspace with a stage environment.
 */
export const stageRootDomainQuestion: QuestionsFor<Pick<InitConfiguration, 'stageRootDomain'>> = {
    stageRootDomain: {
        type: 'input',
        name: 'stageRootDomain',
        message: 'stage root domain (eg. "test-staging.com")',
        validate: (v?: string) => !!v
    }
};