import { HttpClient, HttpContext, type HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { type Observable, map } from 'rxjs';

import { SUPPRESS_ERROR_TOAST } from '@core/api/api.service';
import type { ResponseData } from '@core/api/api.types';
import { RUNTIME_CONFIG } from '@core/config/runtime-config';

import type { DownloadedFile } from '../types/governance.types';

export const STUDIO_BASE = '/research-studio';

/**
 * The two Research Studio calls that need more than the envelope: a run submission (the W10 retryable admission
 * sends `Retry-After` beside the `-429` envelope) and file downloads (HTML/PDF reports and notebook scripts, whose
 * integrity headers the console shows). Same credentials, interceptors and silent-error context as `ApiService`.
 */
@Injectable({ providedIn: 'root' })
export class StudioHttpService {
  private readonly http = inject(HttpClient);
  private readonly base = `${inject(RUNTIME_CONFIG).apiBaseUrl}/api/v1/lascodia-trading-engine${STUDIO_BASE}`;

  private context(): HttpContext {
    return new HttpContext().set(SUPPRESS_ERROR_TOAST, true);
  }

  /** POST with the full response (headers included). */
  postWithHeaders<T>(path: string, body: unknown): Observable<HttpResponse<ResponseData<T>>> {
    return this.http.post<ResponseData<T>>(`${this.base}${path}`, body ?? {}, {
      withCredentials: true,
      observe: 'response',
      context: this.context(),
    });
  }

  /**
   * A file. A refusal arrives as a JSON envelope (HTTP 200 with `status:false`, or an error status): it is turned back
   * into the envelope and thrown, so the caller shows the engine's own words instead of saving an error as a file.
   */
  download(path: string, fallbackName: string): Observable<DownloadedFile> {
    return this.http
      .get(`${this.base}${path}`, {
        withCredentials: true,
        observe: 'response',
        responseType: 'blob',
        context: this.context(),
      })
      .pipe(
        map((res) => {
          const blob = res.body ?? new Blob();
          const contentType =
            res.headers.get('Content-Type') ?? blob.type ?? 'application/octet-stream';
          if (/json/i.test(contentType)) throw new StudioDownloadRefusal(blob);
          return {
            blob,
            contentType,
            fileName: fileNameOf(res.headers.get('Content-Disposition')) ?? fallbackName,
            sha256: res.headers.get('X-Content-SHA256'),
            manifestSha256: res.headers.get('X-Manifest-SHA256'),
          } satisfies DownloadedFile;
        }),
      );
  }
}

/** A download the engine refused: the body is its JSON envelope. */
export class StudioDownloadRefusal extends Error {
  constructor(readonly body: Blob) {
    super('The engine refused the download.');
    this.name = 'StudioDownloadRefusal';
  }

  /** The engine's message from the envelope (or null when the body is not one). */
  async message$(): Promise<{ message: string | null; code: string | null }> {
    try {
      const env = JSON.parse(await this.body.text()) as { message?: string; responseCode?: string };
      return { message: env.message ?? null, code: env.responseCode ?? null };
    } catch {
      return { message: null, code: null };
    }
  }
}

/** `attachment; filename="x.pdf"; filename*=UTF-8''x.pdf` → `x.pdf`. */
export function fileNameOf(disposition: string | null): string | null {
  if (!disposition) return null;
  const star = /filename\*=(?:UTF-8'')?([^;]+)/i.exec(disposition);
  if (star) {
    try {
      return decodeURIComponent(star[1].trim().replace(/^"|"$/g, ''));
    } catch {
      /* fall through */
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(disposition);
  return plain ? plain[1].trim() : null;
}

/** Saves a downloaded file through a temporary object URL (revoked straight after). */
export function saveDownloadedFile(file: DownloadedFile, doc: Document = document): void {
  const url = URL.createObjectURL(file.blob);
  const a = doc.createElement('a');
  a.href = url;
  a.download = file.fileName;
  a.rel = 'noopener';
  doc.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
