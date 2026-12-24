import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { DemoRole } from 'src/app/demo/demo-data';
import { BehaviorSubject } from 'rxjs';
import { User } from 'src/app/infrastructure/types/user';
import { AuthService } from 'src/app/services/auth.service';
import { HomeDataService } from 'src/app/services/home-data.service';
import { NotificationService } from 'src/app/services/notification.service';
import { grantRole } from 'src/testing/roles';
import { ShellComponent } from './shell.component';

@Component({ template: '' })
class BlankComponent {}

describe('ShellComponent', () => {
  let fixture: ComponentFixture<ShellComponent>;
  const currentUser = signal<User | null>(null);
  const el = () => fixture.nativeElement as HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', component: BlankComponent }]),
        { provide: AuthService, useValue: { currentUser, isAuth$: new BehaviorSubject(true) } },
        { provide: NotificationService, useValue: { connect: () => undefined, unreadNotifications: signal([]) } },
        { provide: HomeDataService, useValue: { start: () => undefined, queue: signal([]) } },
      ],
    });
  });

  const open = async (role: DemoRole, url: string) => {
    grantRole(role);
    currentUser.set({ name: 'Test User', email: '', role });
    fixture = TestBed.createComponent(ShellComponent);
    await TestBed.inject(Router).navigateByUrl(url);
    fixture.detectChanges();
  };
  const hrefs = (selector: string) =>
    Array.from(el().querySelectorAll<HTMLAnchorElement>(`${selector} a`)).map((a) => a.getAttribute('href'));

  it('should offer the same destinations in the phone tab bar as in the app bar', async () => {
    await open('HR Administrator', '/');
    expect(hrefs('.acme-tabbar').length).toBe(5);
    expect(hrefs('.acme-tabbar')).toEqual(hrefs('.acme-topbar__nav'));

    await open('Employee', '/');
    expect(hrefs('.acme-tabbar').length).toBe(4);
    expect(hrefs('.acme-tabbar')).toEqual(hrefs('.acme-topbar__nav'));
  });

  it('should mark the current destination in the tab bar', async () => {
    await open('HR Administrator', '/work/time-off');
    expect(el().querySelector('.acme-tabbar [aria-current="page"]')!.textContent!.trim()).toBe('Time off');
  });

  it("should carry People's section bar on its pages only", async () => {
    await open('HR Administrator', '/documents');
    expect(el().querySelector('app-people-sections')).not.toBeNull();
    await TestBed.inject(Router).navigateByUrl('/work/time-off');
    fixture.detectChanges();
    expect(el().querySelector('app-people-sections')).toBeNull();
  });
});
