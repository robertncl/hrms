import { Employee } from 'src/app/infrastructure/types/employee';
import { awayLabels, csvCell, toCsv } from './people-table';

describe('people table CSV', () => {
  it('should leave ordinary values untouched', () => {
    expect(csvCell('Ada Lovelace')).toBe('Ada Lovelace');
    expect(csvCell("James O'Connor")).toBe("James O'Connor");
  });

  it('should quote values with commas, quotes or line breaks', () => {
    expect(csvCell('Moreau, Lucas')).toBe('"Moreau, Lucas"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
  });

  it('should defuse values a spreadsheet would run as a formula', () => {
    expect(csvCell('=HYPERLINK("http://evil.example","x")')).toBe(`"'=HYPERLINK(""http://evil.example"",""x"")"`);
    expect(csvCell('+1+1')).toBe("'+1+1");
    expect(csvCell('-2+3')).toBe("'-2+3");
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(csvCell('\t=1')).toBe("'\t=1");
  });

  it('should defuse a formula in an exported name', () => {
    const employee: Employee = {
      id: 1, firstName: '=cmd', lastName: 'Doe', email: 'x@acme.com', position: 'QA', level: 'Junior',
      isAvailable: true, profilePicture: '',
    };
    const [, row] = toCsv([employee], {}, () => 'In today').split('\r\n');
    expect(row.startsWith("'=cmd Doe,")).toBeTrue();
  });

  it('should export the job title and department alongside the role', () => {
    const employee: Employee = {
      id: 1, firstName: 'Ada', lastName: 'Lovelace', email: 'ada@acme.com', position: 'Developer', level: 'Lead',
      isAvailable: true, profilePicture: '', jobTitle: 'Head of Engineering', department: 'Engineering', location: 'London',
    };
    const [header, row] = toCsv([employee], { 1: 'Hadron' }, () => 'In today').split('\r\n');

    expect(header).toBe('Name,Email,Job title,Department,Role,Level,Location,Status,Projects');
    expect(row).toBe('Ada Lovelace,ada@acme.com,Head of Engineering,Engineering,Developer,Lead,London,In today,Hadron');
  });
});

describe('awayLabels', () => {
  const today = new Date(2026, 9, 14);
  const absence = { id: 1, employeeId: 4, startDate: '2026-10-12', endDate: '2026-10-20', status: 'Approved' as const };

  it('should say why someone is away to a viewer who was sent the reason', () => {
    expect(awayLabels([{ ...absence, type: 'Sick Leave' }], today)).toEqual({ 4: 'Sick leave until 20 Oct' });
  });

  it('should only say until when to everyone else', () => {
    expect(awayLabels([absence], today)).toEqual({ 4: 'Away until 20 Oct' });
  });
});
