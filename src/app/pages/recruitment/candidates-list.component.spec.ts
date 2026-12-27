import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { CandidatesListComponent } from './candidates-list.component';
import { CandidateService } from 'src/app/services/candidate.service';
import { EmployeeService } from 'src/app/services/employee.service';
import { Candidate } from 'src/app/infrastructure/types/candidate';
import { Employee } from 'src/app/infrastructure/types/employee';

describe('CandidatesListComponent', () => {
  let component: CandidatesListComponent;
  let fixture: ComponentFixture<CandidatesListComponent>;

  const candidates: Candidate[] = [
    {
      id: 1, firstName: 'Jane', lastName: 'Doe', email: 'jane.doe@acme.com',
      position: 'Developer', level: 'Senior', status: 'CV evaluation', offerAccepted: false,
      appliedAt: '2026-10-10',
    },
    {
      id: 2, firstName: 'John', lastName: 'Smith', email: 'john.smith@acme.com',
      position: 'Designer', level: 'Junior', status: 'Interview preparation', offerAccepted: false,
      appliedAt: '2026-10-08',
    },
    {
      id: 3, firstName: 'Ada', lastName: 'Byron', email: 'ada.byron@acme.com',
      position: 'Developer', level: 'Lead', status: 'Approved', offerAccepted: false,
      appliedAt: '2026-10-01',
    },
    {
      id: 4, firstName: 'Rejected', lastName: 'Person', email: 'rp@acme.com',
      position: 'QA', level: 'Middle', status: 'Rejected', offerAccepted: false,
      appliedAt: '2026-10-02',
    },
  ];

  const employees: Employee[] = [
    {
      id: 10, firstName: 'Liam', lastName: 'Chen', email: 'liam.chen@acme.com',
      position: 'Developer', level: 'Senior', isAvailable: true, profilePicture: '',
    },
  ];

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CandidatesListComponent],
      providers: [
        provideRouter([]),
        {
          provide: CandidateService,
          useValue: { getCandidates: () => of(candidates) },
        },
        {
          provide: EmployeeService,
          useValue: { getEmployees: () => of(employees) },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(CandidatesListComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  function columnTitles(): string[] {
    return fixture.debugElement
      .queryAll(By.css('.board-col > header > h2'))
      .map((el) => el.nativeElement.textContent.trim());
  }

  function cardNames(): string[] {
    return fixture.debugElement
      .queryAll(By.css('.board-card .b-name'))
      .map((el) => el.nativeElement.textContent.trim());
  }

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should show the board with all five pipeline columns', () => {
    expect(columnTitles()).toEqual(['New', 'Interview', 'Feedback', 'Offer', 'Onboarding']);
  });

  it('should place each candidate in the column for its stage', () => {
    const columns = fixture.debugElement.queryAll(By.css('.board-col'));
    expect(columns[0].nativeElement.textContent).toContain('Jane Doe');
    expect(columns[1].nativeElement.textContent).toContain('John Smith');
    // Approved without an accepted offer sits at Offer.
    expect(columns[3].nativeElement.textContent).toContain('Ada Byron');
  });

  it('should leave rejected candidates off the board, and show them in the list when asked for', () => {
    expect(cardNames()).not.toContain('Rejected Person');
    expect(fixture.debugElement.query(By.css('[role="switch"]'))).toBeFalsy();

    component.view.set('list');
    fixture.detectChanges();
    const names = () => fixture.debugElement.queryAll(By.css('tbody tr')).map((row) => row.nativeElement.textContent).join();
    expect(names()).not.toContain('Rejected Person');

    const toggle: HTMLInputElement = fixture.debugElement.query(By.css('[role="switch"]')).nativeElement;
    expect(toggle.closest('label')!.textContent).toContain('Show 1 rejected');
    toggle.click();
    fixture.detectChanges();
    expect(names()).toContain('Rejected Person');
  });

  it('should move between the views with the arrow keys', () => {
    const tabs = fixture.debugElement.queryAll(By.css('[role="tab"]')).map((t) => t.nativeElement as HTMLButtonElement);
    expect(tabs.map((t) => t.tabIndex)).toEqual([0, -1]);
    tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true }));
    fixture.detectChanges();
    expect(component.view()).toBe('list');
    expect(document.activeElement).toBe(tabs[1]);
  });

  it('should link each card to the candidate details page', () => {
    const link: HTMLAnchorElement = fixture.debugElement.query(By.css('.board-card')).nativeElement;
    expect(link.getAttribute('href')).toBe('/recruitment/candidates/1');
  });

  it('should filter by role from the picker', () => {
    const select: HTMLSelectElement = fixture.debugElement.query(By.css('#candidate-role')).nativeElement;
    select.value = 'Designer';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(cardNames()).toEqual(['John Smith']);
  });

  it('should filter by the search term', () => {
    const input: HTMLInputElement = fixture.debugElement.query(By.css('#candidate-search')).nativeElement;
    input.value = 'ada';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(cardNames()).toEqual(['Ada Byron']);
  });

  it('should switch to a table when the List tab is chosen', () => {
    const toggle: HTMLButtonElement = fixture.debugElement
      .queryAll(By.css('[role="tab"]'))
      .find((b) => b.nativeElement.textContent.includes('List'))!.nativeElement;
    toggle.click();
    fixture.detectChanges();

    expect(fixture.debugElement.query(By.css('.board'))).toBeFalsy();
    const rows = fixture.debugElement.queryAll(By.css('tbody tr'));
    expect(rows.length).toBe(3);
    expect(rows[0].nativeElement.textContent).toContain('Jane Doe');
  });

  it('should count candidates in play in the summary', () => {
    expect(fixture.debugElement.query(By.css('.page-header p')).nativeElement.textContent)
      .toContain('3 candidates in play');
  });

  it('should say when candidates did not load, and load them on another try', () => {
    const getCandidates = spyOn(TestBed.inject(CandidateService), 'getCandidates');
    getCandidates.and.returnValue(throwError(() => new Error('dropped')));
    fixture = TestBed.createComponent(CandidatesListComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[role="alert"]')!.textContent).toContain("Candidates didn't load.");
    expect(el.textContent).not.toContain('Loading');
    expect(el.textContent).not.toContain('No candidates');

    getCandidates.and.returnValue(of(candidates));
    el.querySelector<HTMLButtonElement>('[role="alert"] button')!.click();
    fixture.detectChanges();
    expect(cardNames()).toContain('Jane Doe');
  });
});
