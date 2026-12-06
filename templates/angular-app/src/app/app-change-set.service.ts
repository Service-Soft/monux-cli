import { inject, Injector, Service } from '@angular/core';
import { ChangeSetService } from '@service-soft/ngx-change-sets/change-sets';
import { ChangeSet } from 'zibri-contract';

import type { UserService } from './services/user.service';

/**
 * What the history of an entity does with who made a change: it names them by the name of their user, and opens that
 * user in a dialog. A change the api made on its own, without a user, has no name.
 */
@Service({ autoProvided: false })
export class AppChangeSetService extends ChangeSetService {
    private readonly injector: Injector = inject(Injector);

    // one request per user, however many of their changes show
    private readonly names: Map<string, Promise<string>> = new Map();

    override async resolveCreatedByName(changeSet: ChangeSet): Promise<string> {
        const userId: string | null | undefined = changeSet.createdBy;
        if (userId == undefined) {
            return await super.resolveCreatedByName(changeSet);
        }
        const name: Promise<string> = this.names.get(userId) ?? this.resolveUserName(userId);
        this.names.set(userId, name);
        return await name;
    }

    override async openCreatedBy(changeSet: ChangeSet): Promise<void> {
        if (changeSet.createdBy == undefined) {
            return;
        }
        const [{ EntityDialogService }, userService] = await Promise.all([
            import('@service-soft/ngx-entity/dialog'),
            this.resolveUserService()
        ]);
        await this.injector.get(EntityDialogService).edit(userService, await userService.resolveById(changeSet.createdBy));
    }

    // a user who was deleted, or whom the logged in user may not read, is named by their id
    private async resolveUserName(userId: string): Promise<string> {
        try {
            return (await (await this.resolveUserService()).resolveById(userId)).name;
        }
        catch {
            return userId;
        }
    }

    // loaded with the first history that shows, rather than with the first page of the app
    private async resolveUserService(): Promise<UserService> {
        const { UserService: userService } = await import('./services/user.service');
        return this.injector.get(userService);
    }
}
