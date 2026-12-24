import { Component, computed, inject, input } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Contract } from 'src/app/infrastructure/types/hiring';
import { HiringService } from 'src/app/services/hiring.service';
import { parseIso } from 'src/app/shared/functions/dates';
import { formatRate } from 'src/app/shared/functions/hiring';

/** Contract staff's terms, on their profile where permanent staff have pay. */
@Component({
  selector: 'app-contract-card',
  template: `
    @if (terms(); as terms) {
      <section class="card" aria-labelledby="contract-title">
        <div class="card-header"><h2 id="contract-title">Contract</h2></div>
        <dl class="details-list">
          <dt>Term</dt><dd>{{ term(terms.last) }}</dd>
          <dt>Engaged</dt><dd>{{ terms.last.engagement }}{{ terms.last.company ? ': ' + terms.last.company : '' }}</dd>
          @if (terms.last.rate) { <dt>Rate</dt><dd>{{ rate(terms.last) }}</dd> }
          <dt>Notice</dt><dd>{{ terms.last.noticeWeeks }} weeks</dd>
          @if (terms.earlier.length) {
            <dt>Earlier terms</dt>
            <dd>@for (contract of terms.earlier; track contract.id) { <div>{{ term(contract) }}{{ contract.rate ? ', ' + rate(contract) : '' }}</div> }</dd>
          }
        </dl>
      </section>
    } @else if (contracts.error()) {
      <p class="alert alert-error" role="alert">The contract didn't load. Reload the page to try again.</p>
    }
  `,
})
export class ContractCardComponent {
  private readonly hiring = inject(HiringService);
  readonly employeeId = input.required<number>();
  readonly contracts = rxResource({ params: () => this.employeeId(), stream: ({ params }) => this.hiring.getContracts(params) });

  readonly terms = computed(() => {
    if (!this.contracts.hasValue()) return null;
    const [last, ...earlier] = [...this.contracts.value()].sort((a, b) => b.endDate.localeCompare(a.endDate));
    return last ? { last, earlier } : null;
  });

  term(contract: Contract) {
    return `${this.day(contract.startDate)} to ${this.day(contract.endDate)}`;
  }

  rate(contract: Contract) {
    return formatRate(contract.rate ?? 0, contract.rateUnit ?? 'Day', contract.currency ?? 'GBP');
  }

  private day(date: string) {
    return parseIso(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }
}
