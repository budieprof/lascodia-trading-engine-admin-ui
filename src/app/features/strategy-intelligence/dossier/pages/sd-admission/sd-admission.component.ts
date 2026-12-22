import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { positiveId } from '@features/portfolio-intelligence/model/pi-logic';

import { SdAdmissionViewComponent } from '../../components/sd-admission-view/sd-admission-view.component';
import { DOSSIER_AREA, entriesOf, withHidden } from '../../model/dossier-logic';
import { DossierApiService } from '../../services/dossier-api.service';
import type { StrategyAdmission } from '../../types/dossier.types';

/** One admission record version (`GET strategy-admissions/{id}`, smx.read) with its evidence, gates and funding. */
@Component({
  selector: 'app-sd-admission',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PanelStateComponent, RefreshButtonComponent, SdAdmissionViewComponent],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    <div class="panel__head">
      <h2>Admission record #{{ id() }}</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <app-rs-panel-state
      [state]="state()"
      (retry)="load()"
      emptyText="The engine returned nothing for this record."
    />
    @if (state().data; as a) {
      <p class="small">
        <a [routerLink]="[area, 'strategies', a.strategyId]"
          >The dossier of strategy #{{ a.strategyId }}</a
        >
      </p>
      <app-sd-admission-view [admission]="a" [link]="false" />
      @if (evidence().length) {
        <section class="panel" aria-labelledby="sd-ad-ev-h" data-testid="sd-ad-evidence">
          <h3 id="sd-ad-ev-h">Evidence at admission</h3>
          <dl class="kv">
            @for (e of evidence(); track e.key) {
              <dt>{{ e.key }}</dt>
              <dd>
                <code class="clip">{{ e.value }}</code>
              </dd>
            }
          </dl>
        </section>
      }
    }
  `,
})
export class SdAdmissionPageComponent implements OnInit {
  private readonly api = inject(DossierApiService);
  private readonly route = inject(ActivatedRoute);
  readonly area = DOSSIER_AREA;
  readonly id = signal('');
  readonly loading = signal(false);
  readonly state = signal<PanelState<StrategyAdmission>>(IDLE);
  readonly evidence = computed(() => entriesOf(this.state().data?.evidence));

  ngOnInit(): void {
    this.id.set(this.route.snapshot.paramMap.get('id') ?? '');
    this.load();
  }

  load(): void {
    const id = positiveId(this.id());
    if (id === null) {
      this.state.set({ status: 'notFound', data: null, message: 'No such admission record id.' });
      return;
    }
    this.loading.set(true);
    this.state.set(LOADING);
    this.api.admission(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.state.set(
          withHidden(
            envelopeState(r, 'The admission record could not be read.'),
            'admission record',
          ),
        );
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(
          withHidden(
            failureState(e, 'The admission record could not be read.'),
            'admission record',
          ),
        );
      },
    });
  }
}
