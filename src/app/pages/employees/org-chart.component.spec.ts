import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { of, throwError } from 'rxjs';
import { Employee } from 'src/app/infrastructure/types/employee';
import { AuthService } from 'src/app/services/auth.service';
import { EmployeeService } from 'src/app/services/employee.service';
import { grantRole } from 'src/testing/roles';
import { OrgChartComponent } from './org-chart.component';

describe('OrgChartComponent', () => {
  let fixture: ComponentFixture<OrgChartComponent>;
  let component: OrgChartComponent;

  const person = (id: number, firstName: string, managerId?: number, extra: Partial<Employee> = {}): Employee => ({
    id, firstName, lastName: 'Test', email: '', position: 'Developer', level: 'Senior', isAvailable: true, profilePicture: '',
    ...(managerId ? { managerId } : {}), ...extra,
  });
  // Olivia ← Liam, Evelyn;  Evelyn ← Henry;  Sophia ← Ava
  const people = [
    person(1, 'Olivia', undefined, { jobTitle: 'Head of Engineering', department: 'Engineering' }),
    person(2, 'Liam', 1, { jobTitle: 'Senior Software Engineer', location: 'London' }),
    person(3, 'Evelyn', 1, { jobTitle: 'Delivery Manager', department: 'Delivery' }),
    person(4, 'Henry', 3, { jobTitle: 'Release Engineer', isAvailable: false }),
    person(5, 'Sophia', undefined, { jobTitle: 'Head of Design' }),
    person(6, 'Ava', 5, { jobTitle: 'Product Designer', department: 'Design' }),
  ];

  const render = (focus = '') => {
    fixture = TestBed.createComponent(OrgChartComponent);
    component = fixture.componentInstance;
    if (focus) fixture.componentRef.setInput('focus', focus);
    fixture.detectChanges();
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: EmployeeService, useValue: { getEmployees: () => of(people) } },
        { provide: AuthService, useValue: { currentUser: signal(null) } },
      ],
    });
    grantRole('Employee');
    render();
  });

  const el = () => fixture.nativeElement as HTMLElement;
  /** Names as shown, indented two spaces per level. */
  const outline = () =>
    Array.from(el().querySelectorAll('.org li')).map((li) =>
      `${'  '.repeat(Number(li.getAttribute('aria-level')) - 1)}${li.querySelector(':scope > .node .who a')!.textContent!.trim()}`);
  const toggle = (name: string) =>
    Array.from(el().querySelectorAll('button.toggle') as NodeListOf<HTMLButtonElement>).find((b) => b.textContent!.includes(`to ${name}`))!;

  it('should show every reporting line, managers first and their teams sorted by name', () => {
    expect(outline()).toEqual([
      'Olivia Test', '  Evelyn Test', '    Henry Test', '  Liam Test',
      'Sophia Test', '  Ava Test',
    ]);
    expect(el().querySelector('.page-header p')!.textContent).toBe('6 people in 2 reporting lines.');
  });

  it('should say how many report to each manager, and how big their whole team is', () => {
    expect(toggle('Olivia Test').textContent!.replace(/\s+/g, ' ').trim()).toBe('2 reports · team of 3 to Olivia Test');
    expect(toggle('Evelyn Test').textContent!.replace(/\s+/g, ' ').trim()).toBe('1 report to Evelyn Test');
  });

  it('should show job title, department and location, and who is away', () => {
    const liam = el().querySelector('#org-2')!;
    expect(liam.textContent).toContain('Senior Software Engineer · London');
    expect(el().querySelector('#org-4 .badge')!.textContent).toContain('Away');
    expect(el().querySelector('#org-2 a')!.getAttribute('href')).toBe('/employees/details/2');
  });

  it('should collapse and expand a team, announcing the state', () => {
    const button = toggle('Olivia Test');
    expect(button.getAttribute('aria-expanded')).toBe('true');
    button.click();
    fixture.detectChanges();
    expect(toggle('Olivia Test').getAttribute('aria-expanded')).toBe('false');
    expect(outline()).toEqual(['Olivia Test', 'Sophia Test', '  Ava Test']);

    component.collapseAll();
    fixture.detectChanges();
    expect(outline()).toEqual(['Olivia Test', 'Sophia Test']);

    component.expandAll();
    fixture.detectChanges();
    expect(outline().length).toBe(6);
  });

  it('should narrow the chart to matches and the managers above them', () => {
    component.collapseAll();
    component.search.set('release');
    fixture.detectChanges();
    expect(outline()).toEqual(['Olivia Test', '  Evelyn Test', '    Henry Test']);
    expect(el().querySelector('#org-4')!.classList).toContain('is-match');
    expect(el().querySelector('#org-1')!.classList).not.toContain('is-match');
    expect(el().textContent).toContain('1 match');

    component.search.set('design');
    fixture.detectChanges();
    expect(outline()).toEqual(['Sophia Test', '  Ava Test']);

    component.search.set('nobody');
    fixture.detectChanges();
    expect(el().querySelector('.empty-state')!.textContent).toContain('Nobody matches “nobody”.');
  });

  it('should open the chart down to a focused person and highlight them', async () => {
    render('4');
    component.collapseAll();
    fixture.detectChanges();
    // A new focus re-opens the line above it.
    fixture.componentRef.setInput('focus', '');
    fixture.detectChanges();
    fixture.componentRef.setInput('focus', '4');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(outline()).toContain('    Henry Test');
    expect(el().querySelector('#org-4')!.classList).toContain('is-focus');
  });

  it('should say when the chart did not load, and load it on another try', () => {
    const getEmployees = spyOn(TestBed.inject(EmployeeService), 'getEmployees');
    getEmployees.and.returnValue(throwError(() => new Error('dropped')));
    render();
    expect(el().querySelector('[role="alert"]')!.textContent).toContain("The org chart didn't load.");
    expect(el().textContent).not.toContain('Loading');

    getEmployees.and.returnValue(of(people));
    el().querySelector<HTMLButtonElement>('[role="alert"] button')!.click();
    fixture.detectChanges();
    expect(outline().length).toBe(people.length);
  });
});
