import { Property } from '@service-soft/ngx-entity/entity';
import { TenantModel } from '{{=contractPackage}}';

/**
 * A tenant of the api, as the admin app shows and renames it. Deactivating and deleting it are actions of its row, see
 * the TenantService.
 */
export class Tenant implements TenantModel {
    @Property.string({ displayName: $localize`:@@tenant.id:Id`, format: 'uuid', omitForCreate: true, readonly: true, display: false })
    id!: string;

    @Property.string({ displayName: $localize`:@@tenant.name:Name` })
    name!: string;

    @Property.date({ displayName: $localize`:@@tenant.deactivatedAt:Deactivated`, required: false, omitForCreate: true, omitForUpdate: true, readonly: true })
    deactivatedAt?: Date | null;
}
