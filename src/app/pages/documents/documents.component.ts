import { Component, ElementRef, computed, effect, inject, input, signal, viewChild } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { Observable, forkJoin } from 'rxjs';
import {
  DOCUMENT_CATEGORIES,
  DOCUMENT_TYPES,
  DocumentCategory,
  DocumentRecord,
  MAX_DOCUMENT_BYTES,
  SELF_SERVICE_CATEGORIES,
} from 'src/app/infrastructure/types/document';
import { DocumentService, saveFile } from 'src/app/services/document.service';
import { EmployeeService } from 'src/app/services/employee.service';
import { PermissionsService } from 'src/app/services/permissions.service';
import { AccessScope } from 'src/app/services/access-scope.service';
import { PeopleSectionsComponent } from 'src/app/shared/components/people-sections.component';
import { enableLightDismissFallback } from 'src/app/shared/functions/light-dismiss';
import { toIsoDate } from 'src/app/shared/functions/dates';
import { daysToExpiry, documentProblem, extensionOf, formatBytes, hasAcknowledged, safeFileName } from 'src/app/shared/functions/documents';

type Draft = {
  employeeId: number | null;
  title: string;
  category: DocumentCategory;
  expiresAt: string;
  requiresAcknowledgement: boolean;
  file: { name: string; type: string; size: number; content: string } | null;
};

const ACCEPT = Object.entries(DOCUMENT_TYPES).flatMap(([type, exts]) => [type, ...exts.map((e) => `.${e}`)]).join(',');

@Component({
  selector: 'app-documents',
  template: `
    <div class="page">
      <app-people-sections />
      <div class="page-header">
        <div>
          <h1>Documents</h1>
          <p>Company policies for everyone. Contracts, payslips and personal documents only for the person and HR.</p>
        </div>
        @if (canManage()) {
          <div class="page-actions">
            <button class="btn" type="button" (click)="openUpload(null)">Publish a policy</button>
          </div>
        }
      </div>

      @if (error()) {
        <p class="alert alert-error" role="alert">{{ error() }}</p>
      }
      @if (saved()) {
        <p class="alert alert-info" role="status">{{ saved() }}</p>
      }

      @if (data.hasValue()) {
        <section class="card flush" aria-labelledby="policies-title">
          <div class="card-header"><h2 id="policies-title">Company policies</h2></div>
          <ul class="docs" role="list">
            @for (doc of policies(); track doc.id) {
              <li>
                <div class="doc">
                  <button class="link-btn title" type="button" (click)="download(doc)">{{ doc.title }}</button>
                  <span class="muted small">
                    {{ meta(doc) }}
                    @if (doc.requiresAcknowledgement && canManage()) {
                      · {{ doc.acknowledgements?.length ?? 0 }} of {{ headcount() }} acknowledged
                    }
                  </span>
                </div>
                @if (doc.requiresAcknowledgement && ownId() !== undefined) {
                  @if (acknowledged(doc); as at) {
                    <span class="badge badge-good">Acknowledged {{ shortDate(at) }}</span>
                  } @else {
                    <button class="btn btn-sm btn-primary" type="button" [disabled]="busy()" (click)="acknowledge(doc)">
                      Acknowledge<span class="visually-hidden"> {{ doc.title }}</span>
                    </button>
                  }
                }
                @if (canManage()) {
                  <button class="btn btn-sm btn-quiet-danger" type="button" [disabled]="busy()" (click)="remove(doc)">
                    Remove<span class="visually-hidden"> {{ doc.title }}</span>
                  </button>
                }
              </li>
            } @empty {
              <li class="empty-state">No policies published yet.</li>
            }
          </ul>
        </section>

        @if (canManage()) {
          <div class="toolbar">
            <label for="doc-person">Documents for</label>
            <select id="doc-person" class="input" (change)="person.set(+$any($event.target).value || null)">
              <option value="" [selected]="person() === null">Choose a person</option>
              @for (p of people(); track p.id) {
                <option [value]="p.id" [selected]="p.id === person()">{{ p.firstName }} {{ p.lastName }}</option>
              }
            </select>
          </div>
        }

        @if (shownPerson() !== null) {
          <section class="card flush" aria-labelledby="mine-title">
            <div class="card-header">
              <h2 id="mine-title">{{ shownPerson() === ownId() ? 'Your documents' : personName() + "'s documents" }}</h2>
              <button class="btn btn-sm" type="button" (click)="openUpload(shownPerson())">Upload</button>
            </div>
            <ul class="docs" role="list">
              @for (doc of personal(); track doc.id) {
                <li>
                  <div class="doc">
                    <button class="link-btn title" type="button" (click)="download(doc)">{{ doc.title }}</button>
                    <span class="muted small">{{ doc.category }} · {{ meta(doc) }}</span>
                  </div>
                  @if (expiry(doc); as e) {
                    <span class="badge" [class.badge-warning]="e.soon" [class.badge-critical]="e.lapsed">{{ e.label }}</span>
                  }
                  @if (canRemove(doc)) {
                    <button class="btn btn-sm btn-quiet-danger" type="button" [disabled]="busy()" (click)="remove(doc)">
                      Remove<span class="visually-hidden"> {{ doc.title }}</span>
                    </button>
                  }
                </li>
              } @empty {
                <li class="empty-state">No documents on file.</li>
              }
            </ul>
          </section>
        }
      } @else if (data.error()) {
        <p class="alert alert-error" role="alert">Documents didn't load. Reload the page to try again.</p>
      } @else {
        <p class="loading">Loading documents…</p>
      }

      <dialog #uploadDialog closedby="any" aria-labelledby="upload-title" class="wide">
        <h2 id="upload-title">{{ draft().employeeId === null ? 'Publish a policy' : 'Upload a document' }}</h2>
        <p>PDF, PNG, JPEG or plain text, up to {{ maxSize }}. {{ draft().employeeId === null ? 'Everyone will see it.' : 'Only ' + (draft().employeeId === ownId() ? 'you' : uploadName()) + ' and HR will see it.' }}</p>
        <form (submit)="$event.preventDefault(); upload()" novalidate>
          <div class="form-grid">
            <div class="field span-all">
              <label for="doc-file">File</label>
              <input id="doc-file" type="file" [attr.accept]="accept" (change)="pick($event)" />
            </div>
            <div class="field span-all">
              <label for="doc-title">Title</label>
              <input id="doc-title" type="text" maxlength="120" [value]="draft().title" (input)="patch({ title: $any($event.target).value })" />
            </div>
            @if (draft().employeeId !== null) {
              <div class="field">
                <label for="doc-category">Category</label>
                <select id="doc-category" (change)="patch({ category: $any($event.target).value })">
                  @for (c of categories(); track c) {
                    <option [value]="c" [selected]="c === draft().category">{{ c }}</option>
                  }
                </select>
              </div>
              <div class="field">
                <label for="doc-expires">Expires <span class="acme-label__optional">(optional)</span></label>
                <input id="doc-expires" type="date" [value]="draft().expiresAt" (input)="patch({ expiresAt: $any($event.target).value })" />
              </div>
            } @else {
              <label class="span-all check">
                <input type="checkbox" [checked]="draft().requiresAcknowledgement"
                  (change)="patch({ requiresAcknowledgement: $any($event.target).checked })" />
                Everyone has to acknowledge it
              </label>
            }
            @if (problem(); as problem) {
              <p class="span-all problem" role="status">{{ problem }}</p>
            }
          </div>
          <div class="dialog-actions">
            <button class="btn" type="button" (click)="uploadDialog.close()">Cancel</button>
            <button class="btn btn-primary" type="submit" [disabled]="busy() || !draft().file || !!problem()">
              {{ draft().employeeId === null ? 'Publish' : 'Upload' }}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  `,
  styles: `
    .docs { list-style: none; margin: 0; padding: 0; }
    .docs li {
      display: flex; align-items: center; gap: var(--acme-space-3); flex-wrap: wrap;
      padding: var(--acme-space-3) var(--acme-space-5); border-top: 1px solid var(--acme-color-border);
    }
    .doc { display: grid; gap: 2px; flex: 1 1 16rem; min-width: 0; }
    .title { font-weight: 600; text-align: left; overflow-wrap: anywhere; }
    .toolbar { align-items: center; }
    .toolbar label { font-weight: 600; }
    .check { display: flex; align-items: center; gap: var(--acme-space-2); }
    .problem { margin: 0; font-size: var(--acme-text-sm); color: var(--acme-color-danger); }
  `,
  imports: [PeopleSectionsComponent],
})
export class DocumentsComponent {
  /** `?employeeId=` from a profile: HR opens straight onto that person. */
  employeeId = input<string>('');

  private readonly documents = inject(DocumentService);
  private readonly employeeService = inject(EmployeeService);
  private readonly access = inject(AccessScope);
  readonly canManage = inject(PermissionsService).can('ManageDocuments');
  readonly ownId = this.access.ownId;
  readonly accept = ACCEPT;
  readonly maxSize = formatBytes(MAX_DOCUMENT_BYTES);
  private readonly today = toIsoDate(new Date());

  readonly data = rxResource({
    stream: () => forkJoin({ employees: this.employeeService.getEmployees(), documents: this.documents.getDocuments() }),
  });
  private readonly loaded = computed(() => (this.data.hasValue() ? this.data.value() : { employees: [], documents: [] }));
  readonly people = computed(() => [...this.loaded().employees].sort((a, b) => a.firstName.localeCompare(b.firstName)));
  readonly headcount = computed(() => this.loaded().employees.length);

  /** For HR: whose documents to show. Everyone else sees their own. */
  readonly person = signal<number | null>(null);
  readonly shownPerson = computed(() => (this.canManage() ? this.person() : (this.ownId() ?? null)));
  readonly personName = computed(() => {
    const p = this.loaded().employees.find((e) => e.id === this.shownPerson());
    return p ? `${p.firstName} ${p.lastName}` : '';
  });

  readonly policies = computed(() =>
    this.loaded().documents.filter((d) => d.employeeId === undefined || d.employeeId === null)
      .sort((a, b) => Number(!!b.requiresAcknowledgement) - Number(!!a.requiresAcknowledgement) || b.uploadedAt.localeCompare(a.uploadedAt)));
  readonly personal = computed(() =>
    this.loaded().documents.filter((d) => d.employeeId === this.shownPerson())
      .sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt)));

  constructor() {
    effect(() => {
      const id = Number(this.employeeId());
      if (id) this.person.set(id);
    });
  }

  meta(doc: DocumentRecord) {
    return `${formatBytes(doc.size)} · added ${this.shortDate(doc.uploadedAt)} by ${doc.uploadedBy}`;
  }

  acknowledged(doc: DocumentRecord): string | null {
    return hasAcknowledged(doc, this.ownId()) ? doc.acknowledgements!.find((a) => a.employeeId === this.ownId())!.at : null;
  }

  expiry(doc: DocumentRecord) {
    const days = daysToExpiry(doc, this.today);
    if (days === null) return null;
    if (days < 0) return { label: `Expired ${this.shortDate(doc.expiresAt!)}`, soon: false, lapsed: true };
    return { label: days <= 30 ? `Expires in ${days} ${days === 1 ? 'day' : 'days'}` : `Expires ${this.shortDate(doc.expiresAt!)}`, soon: days <= 30, lapsed: false };
  }

  canRemove(doc: DocumentRecord) {
    return this.canManage() || (doc.uploadedById !== undefined && doc.uploadedById === this.ownId());
  }

  shortDate(date: string) {
    return new Date(`${date}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  // ---------- Actions ----------

  readonly busy = signal(false);
  readonly error = signal('');
  readonly saved = signal('');

  download(doc: DocumentRecord) {
    this.error.set('');
    this.documents.getFile(doc.id).subscribe({
      next: ({ blob, fileName }) => saveFile(blob, fileName),
      error: (error: HttpErrorResponse) => this.error.set(error.error?.message ?? "That file didn't download. Try again."),
    });
  }

  acknowledge(doc: DocumentRecord) {
    this.run(this.documents.acknowledge(doc.id), `Acknowledged “${doc.title}”.`);
  }

  remove(doc: DocumentRecord) {
    this.run(this.documents.remove(doc.id), `Removed “${doc.title}”.`);
  }

  private run(action: Observable<unknown>, done: string, after?: () => void) {
    this.busy.set(true);
    this.error.set('');
    this.saved.set('');
    action.subscribe({
      next: () => {
        this.busy.set(false);
        this.saved.set(done);
        after?.();
        this.data.reload();
      },
      error: (error: HttpErrorResponse) => {
        this.busy.set(false);
        after?.();
        this.error.set(error.error?.message ?? "That didn't save. Try again.");
      },
    });
  }

  // ---------- Upload ----------

  private readonly uploadDialog = viewChild<ElementRef<HTMLDialogElement>>('uploadDialog');
  readonly draft = signal<Draft>({ employeeId: null, title: '', category: 'Other', expiresAt: '', requiresAcknowledgement: true, file: null });
  readonly categories = computed<DocumentCategory[]>(() =>
    this.canManage() ? DOCUMENT_CATEGORIES.filter((c) => c !== 'Policy') : SELF_SERVICE_CATEGORIES);
  readonly uploadName = computed(() => this.loaded().employees.find((e) => e.id === this.draft().employeeId)?.firstName ?? 'they');

  patch(changes: Partial<Draft>) {
    this.draft.update((d) => ({ ...d, ...changes }));
  }

  /** The upload as the API will check it, with the same rules. */
  private readonly upload$ = computed(() => {
    const d = this.draft();
    if (!d.file) return null;
    return {
      ...(d.employeeId !== null ? { employeeId: d.employeeId } : {}),
      title: d.title.trim(),
      fileName: safeFileName(d.file.name),
      category: d.employeeId === null ? ('Policy' as const) : d.category,
      mimeType: d.file.type,
      size: d.file.size,
      content: d.file.content,
      ...(d.expiresAt && d.employeeId !== null ? { expiresAt: d.expiresAt } : {}),
      ...(d.employeeId === null && d.requiresAcknowledgement ? { requiresAcknowledgement: true } : {}),
    };
  });
  readonly problem = computed(() => {
    const upload = this.upload$();
    return upload ? documentProblem(upload) : null;
  });

  openUpload(employeeId: number | null) {
    this.draft.set({
      employeeId, title: '', category: this.canManage() ? 'Contract' : 'Identity', expiresAt: '', requiresAcknowledgement: true, file: null,
    });
    const dialog = this.uploadDialog()?.nativeElement;
    if (!dialog) return;
    dialog.querySelector<HTMLInputElement>('#doc-file')!.value = '';
    this.error.set('');
    enableLightDismissFallback(dialog);
    dialog.showModal();
  }

  /** Reads the chosen file; the title defaults to its name. */
  pick(event: Event) {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    // Browsers leave the type empty for some files: go by the extension then.
    const type = file.type || Object.keys(DOCUMENT_TYPES).find((t) => DOCUMENT_TYPES[t].includes(extensionOf(file.name))) || '';
    if (file.size > MAX_DOCUMENT_BYTES * 2) {
      this.patch({ file: { name: file.name, type, size: file.size, content: '' } });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      // Re-label the data URL with the type we checked against, so the API sees one consistent type.
      const raw = String(reader.result ?? '');
      const content = `data:${type};base64,${raw.slice(raw.indexOf(',') + 1)}`;
      this.patch({
        file: { name: file.name, type, size: file.size, content },
        title: this.draft().title || file.name.replace(/\.[^.]+$/, ''),
      });
    };
    reader.readAsDataURL(file);
  }

  upload() {
    const upload = this.upload$();
    if (!upload || documentProblem(upload)) return;
    const dialog = this.uploadDialog()?.nativeElement;
    this.run(this.documents.upload(upload), upload.category === 'Policy' ? `Published “${upload.title}”.` : `Uploaded “${upload.title}”.`, () => dialog?.close());
  }
}
