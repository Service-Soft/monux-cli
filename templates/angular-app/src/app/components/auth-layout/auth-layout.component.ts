import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';

/**
 * The page around logging in, resetting a password and accepting an invitation, see auth.routes.ts: the pages of
 * ngx-auth draw only their heading and form, so their width and the space around them come from here.
 */
@Component({
    selector: 'app-auth-layout',
    templateUrl: './auth-layout.component.html',
    imports: [RouterOutlet]
})
export class AuthLayoutComponent {}