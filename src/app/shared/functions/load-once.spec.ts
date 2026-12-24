import { loadOnce } from './load-once';

describe('loadOnce', () => {
  it('should load once, however many ask', async () => {
    const load = jasmine.createSpy('load').and.resolveTo('module');
    const get = loadOnce(load);
    expect(await Promise.all([get(), get()])).toEqual(['module', 'module']);
    expect(await get()).toBe('module');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('should try again after a failure', async () => {
    const load = jasmine.createSpy('load').and.returnValues(Promise.reject(new Error('offline')), Promise.resolve('module'));
    const get = loadOnce(load);
    await expectAsync(get()).toBeRejectedWithError('offline');
    expect(await get()).toBe('module');
  });
});
