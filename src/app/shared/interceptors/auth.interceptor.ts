import { HttpErrorResponse, HttpHandlerFn, HttpRequest, HttpInterceptorFn } from '@angular/common/http';
import { Injector, inject } from '@angular/core';
import { Router } from '@angular/router';
import { tap } from 'rxjs';
import { AuthService } from 'src/app/services/auth.service';
import { isApiRequest } from './api-url.interceptor';

/** Sign-in, sign-out and the startup check handle their own refusals. */
const isAuthRoute = (url: string) => /\/api\/auth\/[a-z]+(?:\?|$)/.test(url);

/**
 * Attaches the session token to requests bound for our own API, and sends the
 * person back to sign in once the API says that session is over. Without
 * that, a page open past the 12 hours just stops loading and saving.
 */
export const authInterceptor: HttpInterceptorFn = (
    req: HttpRequest<any>,
    next: HttpHandlerFn,
) => {
    const authService = inject(AuthService);
    const injector = inject(Injector);
    const token = authService.getToken();
    // Only attach the token to requests bound for our own API.
    if (!token || !isApiRequest(req.url)) {
        return next(req);
    }
    return next(req.clone({ setHeaders: { Authorization: `Bearer ${token}` } })).pipe(
        tap({
            error: (error: unknown) => {
                if (!(error instanceof HttpErrorResponse) || error.status !== 401 || isAuthRoute(req.url)) return;
                // Several requests can fail together: only the first ends the session.
                if (authService.endExpiredSession(token)) {
                    injector.get(Router).navigate(['/login'], { queryParams: { ended: 1 } });
                }
            },
        }),
    );
}
