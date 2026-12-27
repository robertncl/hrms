import { TestBed } from '@angular/core/testing';
import { Observable, Subject, of, throwError } from 'rxjs';
import { loadable } from './loadable';

describe('loadable', () => {
  const create = <T>(load: () => Observable<T>) => TestBed.runInInjectionContext(() => loadable(load));

  it('should hold the result, and nothing before it arrives', () => {
    const response = new Subject<string>();
    const data = create(() => response);
    expect(data.value()).toBeUndefined();
    expect(data.failed()).toBeFalse();

    response.next('loaded');
    expect(data.value()).toBe('loaded');
  });

  it('should keep a failure as state, and clear it when a retry works', () => {
    const responses = [throwError(() => new Error('dropped')), of('loaded')];
    const data = create(() => responses.shift()!);
    expect(() => data.value()).not.toThrow();
    expect(data.failed()).toBeTrue();

    data.retry();
    expect(data.failed()).toBeFalse();
    expect(data.value()).toBe('loaded');
  });

  it('should keep what had loaded when a later try fails', () => {
    const responses: Observable<string>[] = [of('first'), throwError(() => new Error('dropped'))];
    const data = create(() => responses.shift()!);
    data.retry();
    expect(data.failed()).toBeTrue();
    expect(data.value()).toBe('first');
  });
});
