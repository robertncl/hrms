import { Route } from '@angular/router';
import { lastValueFrom, of, throwError } from 'rxjs';
import { routes } from '../app.routes';
import { IdlePreload } from './idle-preload';

describe('IdlePreload', () => {
  const strategy = new IdlePreload();
  const run = (route: Route, load: jasmine.Spy) => lastValueFrom(strategy.preload(route, load), { defaultValue: 'nothing' });
  const setConnection = (connection: object) =>
    Object.defineProperty(navigator, 'connection', { value: connection, configurable: true });

  beforeEach(() => setConnection({ saveData: false, effectiveType: '4g' }));
  // Uncovers the browser's own property again.
  afterEach(() => { delete (navigator as { connection?: unknown }).connection; });

  it('should fetch a marked page, but not before the browser is idle', async () => {
    const load = jasmine.createSpy().and.returnValue(of('page'));
    const done = run({ data: { preload: true } }, load);
    expect(load).not.toHaveBeenCalled();
    expect(await done).toBe('page');
  });

  it('should leave every other page until it is opened', async () => {
    const load = jasmine.createSpy();
    expect(await run({}, load)).toBe('nothing');
    expect(load).not.toHaveBeenCalled();
  });

  it('should fetch nothing ahead of time for someone saving data or on 2G', async () => {
    const load = jasmine.createSpy();
    for (const connection of [{ saveData: true, effectiveType: '4g' }, { saveData: false, effectiveType: 'slow-2g' }]) {
      setConnection(connection);
      expect(await run({ data: { preload: true } }, load)).toBe('nothing');
    }
    expect(load).not.toHaveBeenCalled();
  });

  it('should keep a failed download to itself', async () => {
    const load = jasmine.createSpy().and.returnValue(throwError(() => new Error('dropped')));
    expect(await run({ data: { preload: true } }, load)).toBe('nothing');
  });

  it('should cover the five pages of the main navigation', () => {
    const marked = routes.flatMap((r) => r.children ?? []).filter((r) => r.data?.['preload']).map((r) => r.path);
    expect(marked).toEqual(['dashboard', 'employees', 'recruitment', 'learning', 'work']);
  });
});
