import { Contract, Offer, OfferTerms } from 'src/app/infrastructure/types/hiring';
import { candidateProblem, contractCost, extensionProblem, extensionStart, formatRate, jobProblem, latestContract, nextOfferStatus, offerLetter, offerProblem, offerStatusOn, termsOf } from './hiring';

const TODAY = '2027-01-11';
const people = [{ id: 1 }, { id: 2 }];
const permanent: OfferTerms = {
  employmentType: 'Permanent', title: 'Senior Engineer', department: 'Engineering', location: 'London', managerId: 1, startDate: '2027-02-01',
  currency: 'GBP', baseSalary: 80_000, probationMonths: 3, noticeWeeks: 4, expiresAt: '2027-01-18',
};
const contract: OfferTerms = {
  employmentType: 'Contract', title: 'Platform Engineer', department: 'Engineering', location: 'Berlin', managerId: 1, startDate: '2027-02-01', endDate: '2027-07-30',
  currency: 'EUR', rate: 500, rateUnit: 'Day', engagement: 'Agency', company: 'Northlight', noticeWeeks: 2, expiresAt: '2027-01-18',
};

describe('hiring rules', () => {
  it('should accept complete permanent and contract offers', () => {
    expect(offerProblem(permanent, people, TODAY)).toBeNull();
    expect(offerProblem(contract, people, TODAY)).toBeNull();
    expect(offerProblem({ ...contract, engagement: 'Direct', company: undefined }, people, TODAY)).toBeNull();
  });

  it('should refuse offers that make no sense', () => {
    const bad: [OfferTerms, Partial<Record<keyof OfferTerms, unknown>>][] = [
      [permanent, { title: ' ' }], [permanent, { managerId: 99 }], [permanent, { startDate: '2027-01-10' }], [permanent, { baseSalary: undefined }],
      [permanent, { baseSalary: 80_000.5 }], [permanent, { probationMonths: 13 }], [permanent, { noticeWeeks: -1 }], [permanent, { expiresAt: '2027-01-10' }],
      [permanent, { expiresAt: '2027-02-02' }], [permanent, { currency: 'USD' }], [permanent, { employmentType: 'Intern' }],
      [contract, { rate: 0 }], [contract, { rate: 50_000 }], [contract, { rate: NaN }], [contract, { rateUnit: 'toString' }], [contract, { endDate: '2027-02-01' }],
      [contract, { endDate: '2029-02-02' }], [contract, { company: '' }], [contract, { engagement: 'Friend' }],
    ];
    for (const [offer, change] of bad) {
      expect(offerProblem({ ...offer, ...change }, people, TODAY)).withContext(JSON.stringify(change)).not.toBeNull();
    }
  });

  it('should keep only the terms that fit the type of employment', () => {
    const mixed = { ...permanent, ...contract, id: 7, status: 'Accepted', approvedBy: 'Me' };
    const terms = termsOf(mixed);
    expect(Object.keys(terms)).not.toContain('baseSalary');
    expect(Object.keys(terms)).not.toContain('status');
    expect(terms.rate).toBe(500);
    expect(Object.keys(termsOf({ ...mixed, employmentType: 'Permanent' }))).not.toContain('rate');
    expect(termsOf({ ...contract, engagement: 'Direct' }).company).toBeUndefined();
  });

  it('should move offers one step at a time', () => {
    expect(nextOfferStatus('Draft', 'submit')).toBe('Awaiting approval');
    expect(nextOfferStatus('Awaiting approval', 'return')).toBe('Draft');
    expect(nextOfferStatus('Draft', 'send')).toBeNull();
    expect(nextOfferStatus('Awaiting approval', 'send')).toBeNull();
    expect(nextOfferStatus('Approved', 'accept')).toBeNull();
    expect(nextOfferStatus('Expired', 'accept')).toBeNull();
    expect(nextOfferStatus('Sent', 'constructor')).toBeNull();
  });

  it('should expire a sent offer after its last day, not on it', () => {
    expect(offerStatusOn({ status: 'Sent', expiresAt: TODAY }, TODAY)).toBe('Sent');
    expect(offerStatusOn({ status: 'Sent', expiresAt: '2027-01-10' }, TODAY)).toBe('Expired');
    expect(offerStatusOn({ status: 'Accepted', expiresAt: '2027-01-10' }, TODAY)).toBe('Accepted');
  });

  it('should check jobs and candidates', () => {
    const job = { title: 'QA', position: 'QA', level: 'Lead', department: 'Quality', location: 'Remote', employmentType: 'Contract', openings: 1, hiringManagerId: 2, status: 'Open' };
    expect(jobProblem(job, people)).toBeNull();
    for (const change of [{ openings: 0 }, { hiringManagerId: 9 }, { status: 'Lost' }, { employmentType: '' }]) expect(jobProblem({ ...job, ...change }, people)).not.toBeNull();
    const candidate = { firstName: 'Ada', lastName: 'Byron', email: 'ada@mail.demo', position: 'QA', level: 'Lead', status: 'CV evaluation' };
    expect(candidateProblem(candidate, people)).toBeNull();
    for (const change of [{ email: 'ada' }, { rating: 6 }, { source: 'Dream' }, { interviewerId: 9 }, { status: 'Hired' }]) expect(candidateProblem({ ...candidate, ...change }, people)).not.toBeNull();
  });

  it('should follow an extension on from the last contract, or from today once it has lapsed', () => {
    const contracts = [{ employeeId: 1, endDate: '2027-03-31' }, { employeeId: 1, endDate: '2026-12-31' }, { employeeId: 2, endDate: '2028-01-01' }] as Contract[];
    expect(latestContract(contracts, 1)!.endDate).toBe('2027-03-31');
    expect(latestContract(contracts, 3)).toBeUndefined();
    expect(extensionStart(contracts[0], TODAY)).toBe('2027-04-01');
    expect(extensionStart(contracts[1], TODAY)).toBe(TODAY);
    expect(extensionProblem({ rate: 500, rateUnit: 'Day', endDate: '2027-06-30' }, contracts[0], TODAY)).toBeNull();
    expect(extensionProblem({ rate: 500, rateUnit: 'Day', endDate: '2027-04-01' }, contracts[0], TODAY)).toContain('after it starts');
  });

  it('should price a contract by the working day', () => {
    // Monday to Friday, no holidays.
    const week = { startDate: '2027-02-01', endDate: '2027-02-05', location: 'London' };
    expect(contractCost({ ...week, rate: 500, rateUnit: 'Day' })).toBe(2500);
    expect(contractCost({ ...week, rate: 50, rateUnit: 'Hour' })).toBe(2000);
    expect(formatRate(62.5, 'Hour', 'GBP')).toBe('£62.50 an hour');
  });

  it('should write a letter with the terms, and never the note for HR', () => {
    const base = { id: 1, candidateId: 1, candidateName: 'Ada Byron', status: 'Approved', note: 'Pay is a stretch' } as const;
    const salaried = offerLetter({ ...permanent, ...base } as Offer, 'Olivia Bennett');
    expect(salaried).toContain('Dear Ada');
    expect(salaried).toContain('£80,000 a year');
    expect(salaried).not.toContain('stretch');
    const contracted = offerLetter({ ...contract, ...base } as Offer, 'Olivia Bennett');
    expect(contracted).toContain('€500 a day');
    expect(contracted).toContain('through Northlight');
  });
});
