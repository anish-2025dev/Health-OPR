import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { apiDownload, apiFetch, apiUpload } from '@/lib/api-client';
import { ACCEPT, MAX_FILES, fileProblem, formatSize, prepareUpload } from '@/lib/files';
import { Button, ErrorMessage } from '@/components/ui';

/** Picks up to 3 photos/PDFs for a new request (uploaded after the request is created). */
export function FilePicker({ files, onChange }) {
  const [problem, setProblem] = useState(null);
  return (
    <div className="space-y-2">
      <label className="block text-sm font-medium text-slate-700" htmlFor="cl-files">
        Bills or letters (optional)
      </label>
      <input
        id="cl-files"
        type="file"
        multiple
        accept={ACCEPT}
        className="block text-sm"
        disabled={files.length >= MAX_FILES}
        onChange={(e) => {
          const chosen = [...e.target.files];
          e.target.value = '';
          const bad = chosen.map(fileProblem).find(Boolean);
          setProblem(bad ?? null);
          if (bad) return;
          onChange([...files, ...chosen].slice(0, MAX_FILES));
        }}
      />
      <p className="text-xs text-slate-500">
        Up to {MAX_FILES} files. Photos are made smaller before sending; PDFs up to 5 MB. Files are
        deleted automatically some time after HR decides (loans: after full repayment).
      </p>
      {problem && <p className="text-xs text-rose-700">{problem}</p>}
      {files.length > 0 && (
        <ul className="space-y-1 text-sm">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex items-center justify-between gap-2">
              <span className="truncate">
                {f.name} <span className="text-xs text-slate-500">({formatSize(f.size)})</span>
              </span>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => onChange(files.filter((_, j) => j !== i))}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * The files of one request. `base` is `/me/claims/<id>` (employee) or `/hr/claims/<id>` (HR);
 * `canEdit` lets the employee add or remove files while the request is pending.
 */
export function ClaimFiles({ claim, base, canEdit = false }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const files = (claim.attachments ?? []).filter((a) => !a.deleted);
  const refresh = () => qc.invalidateQueries();
  const run = async (fn) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  if (!files.length && !canEdit) return null;
  return (
    <div className="mt-1 space-y-1">
      {files.length > 0 && (
        <ul className="flex flex-wrap gap-2 text-xs">
          {files.map((a) => (
            <li
              key={a.id}
              className="flex items-center gap-1 rounded border border-slate-200 px-2 py-1"
            >
              <button
                type="button"
                className="text-brand-700 underline"
                onClick={() => run(() => apiDownload(`${base}/attachments/${a.id}`, a.fileName))}
              >
                {a.fileName}
              </button>
              <span className="text-slate-500">({formatSize(a.sizeBytes)})</span>
              {canEdit && (
                <button
                  type="button"
                  aria-label={`Remove ${a.fileName}`}
                  className="text-rose-700"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      await apiFetch(`${base}/attachments/${a.id}`, { method: 'DELETE' });
                      refresh();
                    })
                  }
                >
                  ×
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && files.length < MAX_FILES && (
        <label className="inline-block cursor-pointer text-xs text-brand-700 underline">
          Add a file
          <input
            type="file"
            accept={ACCEPT}
            className="sr-only"
            disabled={busy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              const bad = fileProblem(f);
              if (bad) return setError(new Error(bad));
              run(async () => {
                const { body, name } = await prepareUpload(f);
                await apiUpload(`${base}/attachments`, body, name);
                refresh();
              });
            }}
          />
        </label>
      )}
      <ErrorMessage error={error} />
    </div>
  );
}
