import { ChangeSetsFieldData } from '@service-soft/ngx-change-sets/entity-field';
import { Property } from '@service-soft/ngx-entity/entity';
import { ApiRoute, PASSWORD_MIN_LENGTH, UserMembershipModel, UserRowModel } from '{{=contractPackage}}';
import { ChangeSet } from 'zibri-contract';

import { environment } from '../../environment/environment';

/**
 * The membership of a user in a tenant, as their row shows it.
 */
export class UserMembership implements UserMembershipModel {
    @Property.string({ displayName: $localize`:@@userMembership.tenantId:Tenant id`, format: 'uuid', display: false })
    tenantId!: string;

    @Property.string({ displayName: $localize`:@@userMembership.tenantName:Tenant` })
    tenantName!: string;

    @Property.array({ displayName: $localize`:@@userMembership.roles:Roles`, items: { type: 'string' } })
    roles!: string[];

    @Property.date({ displayName: $localize`:@@userMembership.deactivatedAt:Deactivated`, required: false })
    deactivatedAt?: Date | null;
}

/**
 * A user of the api, as the admin app shows and edits them. Its properties are the ones of the UserRowModel the api
 * answers with, see the contract library: to an administrator of a tenant without their own roles, and with only the
 * membership in that tenant.
 */
export class User implements UserRowModel {
    @Property.string({ displayName: $localize`:@@user.id:Id`, format: 'uuid', omitForCreate: true, readonly: true, display: false })
    id!: string;

    @Property.string({ displayName: $localize`:@@user.name:Name`, position: { row: 1, order: 1 } })
    name!: string;

    @Property.string({ displayName: $localize`:@@user.email:Email`, format: 'email', position: { row: 1, order: 2 } })
    email!: string;

    // the first password, which the user changes at their first login. The api never answers it
    @Property.string({ displayName: $localize`:@@user.password:Password`, password: true, minLength: PASSWORD_MIN_LENGTH, omitForUpdate: true, position: { row: 2 } })
    password?: string;

    // the api gives a new user its default role
    @Property.array({ displayName: $localize`:@@user.roles:Platform roles`, items: { type: 'string' }, required: false, omitForCreate: true, readonly: true })
    roles?: string[];

    // changed by the actions of a row, see the UserService
    @Property.array({
        displayName: $localize`:@@user.memberships:Memberships`,
        items: { type: 'object', cls: () => UserMembership },
        omitForCreate: true,
        omitForUpdate: true,
        display: false
    })
    memberships!: UserMembership[];

    @Property.date({ displayName: $localize`:@@user.emailVerifiedAt:Email verified`, required: false, omitForCreate: true, readonly: true })
    emailVerifiedAt?: Date | null;

    @Property.date({ displayName: $localize`:@@user.deactivatedAt:Deactivated`, required: false, omitForCreate: true, readonly: true })
    deactivatedAt?: Date | null;

    // what was changed when and by whom, which can be undone, on the last tab of the form. The api answers it with a
    // user it reads by their id, to an administrator of the application, and undoes it at the routes of this url
    @Property.custom({
        displayName: $localize`:@@user.changeSets:Changes`,
        component: async () => (await import('@service-soft/ngx-change-sets/entity-field')).ChangeSetsFieldComponent,
        data: { changeSetsApiBaseUrl: `${environment.{{=apiPrefix}}_base_url}/${ApiRoute.USERS}` } satisfies ChangeSetsFieldData,
        position: { tab: 'last', tabName: $localize`:@@user.historyTab:History` }
    })
    changeSets?: ChangeSet[];
}
