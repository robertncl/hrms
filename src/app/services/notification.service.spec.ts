import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { Subject } from 'rxjs';
import { MAX_NOTIFICATIONS, NotificationService } from './notification.service';
import { SocketService } from './socket.service';
import { AuthService } from './auth.service';
import { Notification } from '../infrastructure/types/notification';
import { User } from '../infrastructure/types/user';

describe('NotificationService', () => {
  let service: NotificationService;
  let notifications$: Subject<Notification[]>;
  const currentUser = signal<User | null>(null);
  const signInAs = (email: string) => currentUser.set({ name: email, email, role: 'Employee' });
  const save = (owner: string, items: Notification[]) =>
    localStorage.setItem('notifications', JSON.stringify({ owner, items }));

  const mockNotification: Notification = {
    id: 1,
    title: 'New request',
    message: 'A new time off request was submitted',
    type: 'TimeOff',
    read: false,
    date: '2026-01-01',
  };

  beforeEach(() => {
    localStorage.clear();
    notifications$ = new Subject<Notification[]>();
    signInAs('me@acme.com');

    TestBed.configureTestingModule({
      providers: [
        {
          provide: SocketService,
          useValue: { notifications$ },
        },
        { provide: AuthService, useValue: { currentUser } },
      ],
    });

    service = TestBed.inject(NotificationService);
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('should start with an empty notifications list when localStorage is empty', () => {
    expect(service.notifications()).toEqual([]);
  });

  it('should restore notifications from localStorage on construction', () => {
    save('me@acme.com', [mockNotification]);

    const restoredService = TestBed.runInInjectionContext(() => new NotificationService());

    expect(restoredService.notifications()).toEqual([mockNotification]);
  });

  it("should not show one account's saved notifications to another", () => {
    save('someone.else@acme.com', [mockNotification]);
    const restored = TestBed.runInInjectionContext(() => new NotificationService());
    expect(restored.notifications()).toEqual([]);
  });

  it('should drop the list older versions shared between every account', () => {
    localStorage.setItem('notifications', JSON.stringify([mockNotification]));
    const restored = TestBed.runInInjectionContext(() => new NotificationService());
    expect(restored.notifications()).toEqual([]);
  });

  it('should start from the new account’s notifications after a different sign-in', () => {
    service.addNotification(mockNotification);
    TestBed.tick();

    signInAs('next.person@acme.com');
    TestBed.runInInjectionContext(() => service.connect());

    expect(service.notifications()).toEqual([]);
    TestBed.tick();
    expect(JSON.parse(localStorage.getItem('notifications')!).owner).toBe('next.person@acme.com');
  });

  it('should keep only the newest notifications', () => {
    TestBed.runInInjectionContext(() => service.connect());
    for (let id = 1; id <= MAX_NOTIFICATIONS + 10; id++) {
      notifications$.next([{ ...mockNotification, id }]);
    }
    const ids = service.notifications().map((n) => n.id);
    expect(ids.length).toBe(MAX_NOTIFICATIONS);
    expect(ids[0]).toBe(11);
    expect(ids.at(-1)).toBe(MAX_NOTIFICATIONS + 10);
  });

  it('should add a notification', () => {
    service.addNotification(mockNotification);

    expect(service.notifications()).toEqual([mockNotification]);
  });

  it('should mark a single notification as read', () => {
    service.addNotification(mockNotification);
    service.addNotification({ ...mockNotification, id: 2 });

    service.markAsRead(mockNotification);

    expect(service.notifications()).toEqual([
      { ...mockNotification, read: true },
      { ...mockNotification, id: 2, read: false },
    ]);
  });

  it('should mark all notifications as read', () => {
    service.addNotification(mockNotification);
    service.addNotification({ ...mockNotification, id: 2 });

    service.markAllAsRead();

    expect(service.notifications().every((n) => n.read)).toBe(true);
  });

  it('should compute readNotifications and unreadNotifications', () => {
    service.addNotification({ ...mockNotification, id: 1, read: true });
    service.addNotification({ ...mockNotification, id: 2, read: false });

    expect(service.readNotifications()).toEqual([{ ...mockNotification, id: 1, read: true }]);
    expect(service.unreadNotifications()).toEqual([{ ...mockNotification, id: 2, read: false }]);
  });

  it('should add notifications when the socket emits', () => {
    TestBed.runInInjectionContext(() => service.connect());

    notifications$.next([mockNotification]);

    expect(service.notifications()).toEqual([mockNotification]);
  });

  it('should keep the read state of notifications the socket sends again', () => {
    TestBed.runInInjectionContext(() => service.connect());
    notifications$.next([mockNotification]);
    service.markAsRead(mockNotification);

    notifications$.next([mockNotification, { ...mockNotification, id: 2 }]);

    expect(service.notifications()).toEqual([
      { ...mockNotification, read: true },
      { ...mockNotification, id: 2 },
    ]);
  });

  it('should persist notifications to localStorage via the effect', () => {
    service.addNotification(mockNotification);

    TestBed.tick();

    expect(JSON.parse(localStorage.getItem('notifications') ?? '{}')).toEqual({ owner: 'me@acme.com', items: [mockNotification] });
  });

  it('should start empty when the saved notifications are unreadable', () => {
    localStorage.setItem('notifications', '{not json');
    const restored = TestBed.runInInjectionContext(() => new NotificationService());
    expect(restored.notifications()).toEqual([]);
  });
});
