import { tabKeyTarget } from './tab-keys';

describe('tabKeyTarget', () => {
  it('should move between tabs, wrapping at the ends', () => {
    expect(tabKeyTarget('ArrowRight', 0, 3)).toBe(1);
    expect(tabKeyTarget('ArrowRight', 2, 3)).toBe(0);
    expect(tabKeyTarget('ArrowLeft', 0, 3)).toBe(2);
    expect(tabKeyTarget('Home', 2, 3)).toBe(0);
    expect(tabKeyTarget('End', 0, 3)).toBe(2);
  });

  it('should leave other keys alone', () => {
    expect(tabKeyTarget('Enter', 0, 3)).toBeNull();
  });
});
