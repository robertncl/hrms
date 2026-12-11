import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { Notification } from '../infrastructure/types/notification';
import { SocketService } from './socket.service';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AuthService } from './auth.service';

const STORAGE_KEY = 'notifications';

/** The most kept: the feed adds one a minute, so the oldest go first. */
export const MAX_NOTIFICATIONS = 50;

/** What is saved: the notifications, and whose they are. */
type Saved = { owner: string; items: Notification[] };

@Injectable({providedIn: 'root'})
export class NotificationService {
    private readonly socketService = inject(SocketService);
    private readonly user = inject(AuthService).currentUser;
    /** Whose notifications these are, so the next person to sign in on this browser doesn't see them. */
    #owner = ownerOf(this.user()?.email);
    #notifications = signal<Notification[]>(readSaved(this.#owner));
    notifications = this.#notifications.asReadonly();
    readNotifications = computed(() => this.#notifications().filter(n => n.read));
    unreadNotifications = computed(() => this.#notifications().filter(n => !n.read));

    constructor() {
        effect(() => {
            const saved: Saved = { owner: this.#owner, items: this.#notifications() };
            try {
                localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
            } catch {
                // Storage may be full or blocked; notifications still work for this visit.
            }
        });
    }

    connect() {
        // Signed in as someone else since this service started: start from their notifications.
        const owner = ownerOf(this.user()?.email);
        if (owner !== this.#owner) {
            this.#owner = owner;
            this.#notifications.set(readSaved(owner));
        }
        return this.socketService.notifications$.pipe(
            takeUntilDestroyed(),
        ).subscribe(incoming => {
            // Merge by id so notifications already seen keep their read state.
            this.#notifications.update(current => {
                const known = new Set(current.map(n => n.id));
                return newest([...current, ...incoming.filter(n => !known.has(n.id))]);
            });
        });
    }

    addNotification(notification: Notification) {
        this.#notifications.update(value => newest([...value, notification]));
    }

    markAsRead(notification: Notification) {
        this.#notifications.update(value => value.map(n => n.id === notification.id ? {...n, read: true} : n));
    }

    markAllAsRead() {
        this.#notifications.update(value => value.map(n => ({...n, read: true})));
    }
}

const ownerOf = (email: string | undefined) => email?.trim().toLowerCase() ?? '';

/** The latest MAX_NOTIFICATIONS, in the order they came. */
const newest = (notifications: Notification[]) => notifications.slice(-MAX_NOTIFICATIONS);

/**
 * `owner`'s saved notifications, or none if storage is blocked, holds
 * something unreadable, or belongs to someone else. Older versions saved a
 * bare list shared by every account; nobody can tell whose that was, so it is
 * dropped.
 */
function readSaved(owner: string): Notification[] {
    try {
        const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<Saved> | null;
        return saved?.owner === owner && Array.isArray(saved.items) ? newest(saved.items) : [];
    } catch {
        return [];
    }
}
