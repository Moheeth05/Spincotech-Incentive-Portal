// fetch() can't report upload progress, so uploads with a progress bar use XMLHttpRequest.

export interface XhrResult {
  status: number;
  body: unknown;
}

export function xhrUpload(opts: {
  url: string;
  method: 'POST' | 'PUT';
  body: Document | XMLHttpRequestBodyInit;
  headers?: Record<string, string>;
  onProgress?: (fraction: number) => void;
  withCredentials?: boolean;
}): Promise<XhrResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(opts.method, opts.url);
    xhr.withCredentials = !!opts.withCredentials;
    for (const [k, v] of Object.entries(opts.headers ?? {})) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) opts.onProgress?.(e.loaded / e.total);
    };
    xhr.onload = () => {
      let body: unknown = xhr.responseText;
      try {
        body = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        // Non-JSON (e.g. B2's XML error body) — leave as text.
      }
      resolve({ status: xhr.status, body });
    };
    // A CORS rejection or dropped connection surfaces as a network error with status 0.
    xhr.onerror = () => reject(new Error('network'));
    xhr.send(opts.body);
  });
}
