import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { BarListComponent } from './bar-list.component';

describe('BarListComponent', () => {
  let fixture: ComponentFixture<BarListComponent>;
  const bars = () => Array.from(fixture.nativeElement.querySelectorAll('.bar') as NodeListOf<HTMLElement>);
  const shares = () => bars().map((b) => Number(b.style.getPropertyValue('--share')));
  const values = () =>
    Array.from(fixture.nativeElement.querySelectorAll('.value') as NodeListOf<HTMLElement>).map((v) => v.textContent!.trim());

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    fixture = TestBed.createComponent(BarListComponent);
    fixture.componentRef.setInput('items', [
      { label: 'A', value: 50 },
      { label: 'B', value: 25, link: '/b' },
    ]);
  });

  it('should scale bars to the largest value by default', () => {
    fixture.detectChanges();
    expect(shares()).toEqual([1, 0.5]);
    expect(values()).toEqual(['50', '25']);
  });

  it('should support a fixed scale and a unit', () => {
    fixture.componentRef.setInput('scaleMax', 100);
    fixture.componentRef.setInput('unit', '%');
    fixture.detectChanges();
    expect(shares()).toEqual([0.5, 0.25]);
    expect(values()).toEqual(['50%', '25%']);
  });

  it('should keep every bar and its value inside a narrow card', () => {
    fixture.componentRef.setInput('items', [{ label: 'Information Security Essentials', value: 100 }, { label: 'A', value: 0 }]);
    fixture.componentRef.setInput('scaleMax', 100);
    fixture.componentRef.setInput('unit', '%');
    for (const width of [240, 320, 600]) {
      fixture.nativeElement.style.width = `${width}px`;
      fixture.detectChanges();
      const edge = fixture.nativeElement.getBoundingClientRect().right;
      const value = (fixture.nativeElement as HTMLElement).querySelector('.value')!.getBoundingClientRect();
      expect(value.right).withContext(`${width}px`).toBeLessThanOrEqual(edge);
      expect(bars()[0].getBoundingClientRect().width).withContext(`${width}px`).toBeGreaterThan(width / 4);
    }
  });

  it('should link labels that have a link', () => {
    fixture.detectChanges();
    const link = fixture.nativeElement.querySelector('a.label') as HTMLAnchorElement;
    expect(link.textContent).toContain('B');
    expect(link.getAttribute('href')).toBe('/b');
  });
});
