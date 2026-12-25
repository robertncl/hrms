import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { Component, signal } from '@angular/core';
import { DemoRole } from 'src/app/demo/demo-data';
import { User } from 'src/app/infrastructure/types/user';
import { AuthService } from 'src/app/services/auth.service';
import { grantRole } from 'src/testing/roles';
import { PeopleSectionsComponent } from './people-sections.component';

@Component({ template: '' })
class BlankComponent {}

describe('PeopleSectionsComponent', () => {
  let fixture: ComponentFixture<PeopleSectionsComponent>;
  const currentUser = signal<User | null>(null);

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: '**', component: BlankComponent }]), { provide: AuthService, useValue: { currentUser } }],
    });
  });

  const links = (role: DemoRole, employeeId?: number) => {
    grantRole(role);
    currentUser.set({ name: 'Viewer', email: '', role, ...(employeeId ? { employeeId } : {}) });
    fixture = TestBed.createComponent(PeopleSectionsComponent);
    fixture.detectChanges();
    return Array.from(fixture.nativeElement.querySelectorAll('a') as NodeListOf<HTMLAnchorElement>)
      .map((a) => `${a.textContent!.trim()} ${a.getAttribute('href')}`);
  };

  it('should add Compensation for people who can see others\' pay', () => {
    expect(links('HR Administrator')).toEqual(['People /employees/list', 'Org chart /employees/org', 'Projects /work/projects', 'Performance /performance', 'Onboarding /journeys', 'Documents /documents', 'Surveys /surveys', 'Benefits /benefits', 'Compensation /compensation', 'Audit log /audit']);
    expect(links('Team Lead', 1)).toContain('Compensation /compensation');
  });

  it('should give everyone else with a People record their own pay', () => {
    expect(links('Employee', 15)).toEqual(['People /employees/list', 'Org chart /employees/org', 'Projects /work/projects', 'Performance /performance', 'Onboarding /journeys', 'Documents /documents', 'Surveys /surveys', 'Benefits /benefits', 'Your pay /compensation/15']);
  });

  it('should leave pay out for someone with neither', () => {
    expect(links('Recruiter')).toEqual(['People /employees/list', 'Org chart /employees/org', 'Projects /work/projects', 'Performance /performance', 'Onboarding /journeys', 'Documents /documents', 'Surveys /surveys', 'Benefits /benefits']);
  });

  it('should mark the section on screen, detail pages included', async () => {
    links('HR Administrator');
    const current = async (url: string) => {
      await TestBed.inject(Router).navigateByUrl(url);
      fixture.detectChanges();
      return Array.from(fixture.nativeElement.querySelectorAll('[aria-current="page"]') as NodeListOf<HTMLElement>)
        .map((a) => a.textContent!.trim());
    };
    expect(await current('/employees/list?department=Design')).toEqual(['People']);
    expect(await current('/employees/details/4')).toEqual(['People']);
    expect(await current('/employees/org?focus=4')).toEqual(['Org chart']);
    expect(await current('/journeys/2')).toEqual(['Onboarding']);
  });
});
