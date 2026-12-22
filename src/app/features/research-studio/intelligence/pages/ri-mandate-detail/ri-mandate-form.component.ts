import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';

import {
  allowedLevels,
  formFromSpec,
  specFromForm,
  type MandateForm,
} from '../../model/ri-mandates';
import { AGENT_ROLES, OUTCOME_FAMILIES_V1, type MandateSpec } from '../../types/ri.types';

let nextId = 0;

/**
 * The fields of a `ResearchMandateSpec` (issue a mandate; narrow or extend one): title, level (only levels the policy
 * allows), agent role, the four budgets, expiry (UTC), eligible and protected material, allowed tools, per-step caps and
 * the rationale. Emits the full spec on every edit; the page checks it (`policyProblems` / `narrowProblems`) and sends it.
 * Re-seeds when `initial` changes.
 */
@Component({
  selector: 'app-ri-mandate-form',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <fieldset class="form" [attr.data-testid]="testId()">
      <legend class="sr-only">{{ legend() }}</legend>
      <div class="grid2">
        <label class="col" [for]="id + '-title'">
          Title
          <input
            class="input"
            [id]="id + '-title'"
            maxlength="300"
            [disabled]="titleLocked()"
            [ngModel]="f().title"
            (ngModelChange)="patch({ title: $event })"
            [attr.data-testid]="testId() + '-title'"
          />
        </label>
        <label class="col" [for]="id + '-level'">
          Autonomy level
          <select
            [id]="id + '-level'"
            [ngModel]="f().level"
            (ngModelChange)="patch({ level: $event })"
            [attr.data-testid]="testId() + '-level'"
          >
            @for (l of levels(); track l) {
              <option [value]="l">{{ l }}</option>
            }
          </select>
        </label>
        <label class="col" [for]="id + '-role'">
          Agent role
          <select
            [id]="id + '-role'"
            [ngModel]="f().agentRole"
            (ngModelChange)="patch({ agentRole: $event })"
          >
            <option value="">Any role</option>
            @for (r of roles; track r) {
              <option [value]="r">{{ r }}</option>
            }
          </select>
        </label>
        <label class="col" [for]="id + '-exp'">
          Expires (UTC)
          <input
            class="input"
            type="datetime-local"
            [id]="id + '-exp'"
            [ngModel]="f().expiresUtc"
            (ngModelChange)="patch({ expiresUtc: $event })"
            [attr.data-testid]="testId() + '-expires'"
          />
        </label>
      </div>

      <h4>Budgets</h4>
      <div class="grid2">
        <label class="col" [for]="id + '-cs'">
          Compute (seconds)
          <input
            class="input"
            type="number"
            min="0"
            step="1"
            [id]="id + '-cs'"
            [ngModel]="f().budgetComputeSeconds"
            (ngModelChange)="patch({ budgetComputeSeconds: $event })"
            [attr.data-testid]="testId() + '-compute'"
          />
        </label>
        <label class="col" [for]="id + '-tok'">
          LLM tokens
          <input
            class="input"
            type="number"
            min="0"
            step="1"
            [id]="id + '-tok'"
            [ngModel]="f().budgetLlmTokens"
            (ngModelChange)="patch({ budgetLlmTokens: $event })"
            [attr.data-testid]="testId() + '-tokens'"
          />
        </label>
        <label class="col" [for]="id + '-tr'">
          Trials
          <input
            class="input"
            type="number"
            min="0"
            step="1"
            [id]="id + '-tr'"
            [ngModel]="f().budgetTrials"
            (ngModelChange)="patch({ budgetTrials: $event })"
            [attr.data-testid]="testId() + '-trials'"
          />
        </label>
        <label class="col" [for]="id + '-eb'">
          Exposure buckets
          <input
            class="input"
            type="number"
            min="0"
            step="1"
            [id]="id + '-eb'"
            [ngModel]="f().budgetExposureBuckets"
            (ngModelChange)="patch({ budgetExposureBuckets: $event })"
            [attr.data-testid]="testId() + '-buckets'"
          />
        </label>
      </div>

      <h4>Material</h4>
      @if (narrowMode()) {
        <p class="muted small">
          Narrowing keeps the eligible material as it is; protected material can only be added.
        </p>
      }
      <div class="grid2">
        <label class="col" [for]="id + '-ei'">
          Eligible instruments (empty = any the policy allows)
          <input
            class="input"
            [id]="id + '-ei'"
            [disabled]="narrowMode()"
            [ngModel]="f().eligibleInstruments"
            (ngModelChange)="patch({ eligibleInstruments: $event })"
          />
        </label>
        <label class="col" [for]="id + '-ef'">
          Eligible outcome families (empty = any)
          <input
            class="input"
            [id]="id + '-ef'"
            [attr.list]="id + '-families'"
            [disabled]="narrowMode()"
            [ngModel]="f().eligibleFamilies"
            (ngModelChange)="patch({ eligibleFamilies: $event })"
          />
          <datalist [id]="id + '-families'">
            @for (fam of families; track fam) {
              <option [value]="fam"></option>
            }
          </datalist>
        </label>
        <label class="col" [for]="id + '-es'">
          Eligible study ids
          <input
            class="input"
            [id]="id + '-es'"
            [disabled]="narrowMode()"
            [ngModel]="f().eligibleStudies"
            (ngModelChange)="patch({ eligibleStudies: $event })"
          />
        </label>
        <label class="row small" [for]="id + '-ac'">
          <input
            type="checkbox"
            [id]="id + '-ac'"
            [disabled]="narrowMode()"
            [ngModel]="f().agentCreatedStudies"
            (ngModelChange)="patch({ agentCreatedStudies: $event })"
          />
          Studies created by an agent are eligible
        </label>
        <label class="col" [for]="id + '-ps'">
          Protected study ids
          <input
            class="input"
            [id]="id + '-ps'"
            [ngModel]="f().protectedStudies"
            (ngModelChange)="patch({ protectedStudies: $event })"
          />
        </label>
        <label class="col" [for]="id + '-pst'">
          Protected strategy ids
          <input
            class="input"
            [id]="id + '-pst'"
            [ngModel]="f().protectedStrategies"
            (ngModelChange)="patch({ protectedStrategies: $event })"
          />
        </label>
        <label class="col" [for]="id + '-pi'">
          Protected instruments
          <input
            class="input"
            [id]="id + '-pi'"
            [ngModel]="f().protectedInstruments"
            (ngModelChange)="patch({ protectedInstruments: $event })"
          />
        </label>
      </div>

      <h4>Tools and caps</h4>
      <div class="grid2">
        <label class="col" [for]="id + '-tools'">
          Allowed tools (comma separated; empty = every tool of the level)
          <input
            class="input"
            [id]="id + '-tools'"
            [attr.list]="id + '-toolnames'"
            [ngModel]="f().allowedTools"
            (ngModelChange)="patch({ allowedTools: $event })"
            [attr.data-testid]="testId() + '-tools'"
          />
          <datalist [id]="id + '-toolnames'">
            @for (t of toolOptions(); track t) {
              <option [value]="t"></option>
            }
          </datalist>
        </label>
        <label class="col" [for]="id + '-calls'">
          Tool calls per step (empty = policy)
          <input
            class="input"
            type="number"
            min="1"
            step="1"
            [id]="id + '-calls'"
            [ngModel]="f().maxToolCallsPerStep"
            (ngModelChange)="patch({ maxToolCallsPerStep: text($event) })"
          />
        </label>
        <label class="col" [for]="id + '-steps'">
          Steps per run (empty = policy)
          <input
            class="input"
            type="number"
            min="1"
            step="1"
            [id]="id + '-steps'"
            [ngModel]="f().maxStepsPerRun"
            (ngModelChange)="patch({ maxStepsPerRun: text($event) })"
          />
        </label>
      </div>
      <label class="col" [for]="id + '-rat'">
        Rationale
        <textarea
          rows="2"
          maxlength="4000"
          [id]="id + '-rat'"
          [ngModel]="f().rationale"
          (ngModelChange)="patch({ rationale: $event })"
        ></textarea>
      </label>
    </fieldset>
  `,
  styles: [
    `
      .form {
        border: none;
        padding: 0;
        margin: 0;
        min-width: 0;
      }
    `,
  ],
})
export class RiMandateFormComponent {
  readonly initial = input.required<MandateSpec>();
  readonly maxLevel = input<string | null>('L4');
  readonly toolOptions = input<readonly string[]>([]);
  /** Narrow mode: eligibility is kept by the engine, so its fields are read-only. */
  readonly narrowMode = input(false);
  readonly titleLocked = input(false);
  readonly testId = input('ri-mandate-form');
  readonly legend = input('Mandate');
  readonly specChange = output<MandateSpec>();

  readonly id = `ri-mf-${++nextId}`;
  readonly roles = AGENT_ROLES;
  readonly families = OUTCOME_FAMILIES_V1;
  readonly f = signal<MandateForm>(
    formFromSpec({
      title: '',
      level: 'L0',
      budgetComputeSeconds: 0,
      budgetLlmTokens: 0,
      budgetTrials: 0,
      budgetExposureBuckets: 0,
      expiresAtUtc: '',
    }),
  );
  readonly levels = computed(() => {
    const allowed = allowedLevels(this.maxLevel());
    const cur = this.f().level;
    return allowed.includes(cur) ? allowed : [...allowed, cur];
  });

  constructor() {
    effect(() => {
      const spec = this.initial();
      untracked(() => {
        this.f.set(formFromSpec(spec));
        this.specChange.emit(specFromForm(this.f()));
      });
    });
  }

  text(v: unknown): string {
    return v === null || v === undefined ? '' : String(v);
  }

  patch(p: Partial<MandateForm>): void {
    this.f.set({ ...this.f(), ...p });
    this.specChange.emit(specFromForm(this.f()));
  }
}
