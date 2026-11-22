import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ClaimFiles, FilePicker } from './ClaimFiles';
import { fileProblem, formatSize, uploadAll } from '@/lib/files';
import { tokenStore } from '@/lib/api-client';

const json = (status, body) => ({
  ok: status < 400,
  status,
  json: async () => body,
  blob: async () => new Blob(['x']),
});
const wrap = (ui) =>
  render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);
afterEach(() => vi.restoreAllMocks());
const pdf = (name = 'quote.pdf', size = 2000) =>
  new File([new Uint8Array(size)], name, { type: 'application/pdf' });

describe('choosing files', () => {
  it('accepts photos and PDFs up to 5 MB, nothing else', () => {
    expect(fileProblem(pdf())).toBeNull();
    expect(fileProblem(new File(['x'], 'a.png', { type: 'image/png' }))).toBeNull();
    expect(fileProblem(new File(['x'], 'a.exe', { type: 'application/x-msdownload' }))).toMatch(
      /Only photos/,
    );
    expect(fileProblem(pdf('big.pdf', 5 * 1024 * 1024 + 1))).toMatch(/up to 5 MB/);
    expect(formatSize(1500)).toBe('2 KB');
    expect(formatSize(3 * 1024 * 1024)).toBe('3 MB');
  });

  it('keeps at most 3 files and shows a problem for a wrong type', async () => {
    const onChange = vi.fn();
    const { rerender } = render(<FilePicker files={[]} onChange={onChange} />);
    const user = userEvent.setup({ applyAccept: false });
    await user.upload(screen.getByLabelText('Bills or letters (optional)'), [
      pdf('a.pdf'),
      pdf('b.pdf'),
      pdf('c.pdf'),
      pdf('d.pdf'),
    ]);
    expect(onChange.mock.calls[0][0].map((f) => f.name)).toEqual(['a.pdf', 'b.pdf', 'c.pdf']);
    rerender(<FilePicker files={[]} onChange={onChange} />);
    await user.upload(
      screen.getByLabelText('Bills or letters (optional)'),
      new File(['x'], 'run.exe', { type: 'application/x-msdownload' }),
    );
    expect(screen.getByText(/Only photos/)).toBeInTheDocument();
  });
});

describe('uploading and opening files', () => {
  it('uploads each file as the raw body with a plain-ASCII name, and reports failures', async () => {
    tokenStore.set('t');
    const calls = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      calls.push({ url: String(url), headers: init.headers, body: init.body });
      return calls.length === 2
        ? json(415, { error: { code: 'UNSUPPORTED_FILE', message: 'x' } })
        : json(201, { id: 'a1' });
    });
    const failed = await uploadAll('c1', [pdf('Bill ₹ March.pdf'), pdf('second.pdf')]);
    expect(calls[0].url).toMatch(/\/me\/claims\/c1\/attachments$/);
    expect(calls[0].headers['Content-Type']).toBe('application/octet-stream');
    expect(calls[0].headers['X-File-Name']).toBe('Bill  March.pdf');
    expect(calls[0].body).toBeInstanceOf(File);
    expect(failed).toEqual(['second.pdf']);
  });

  it('the employee sees their files and can remove one while pending; HR only opens', async () => {
    tokenStore.set('t');
    const calls = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init = {}) => {
      calls.push({ url: String(url), method: init.method ?? 'GET' });
      return init.method === 'DELETE'
        ? { ok: true, status: 204, json: async () => null }
        : json(200, {});
    });
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const claim = {
      id: 'c1',
      attachments: [
        { id: 'a1', fileName: 'bill.jpg', sizeBytes: 900_000, deleted: false },
        { id: 'a2', fileName: 'old.pdf', sizeBytes: 10, deleted: true },
      ],
    };
    const { unmount } = wrap(<ClaimFiles claim={claim} base="/me/claims/c1" canEdit />);
    expect(screen.queryByText('old.pdf')).toBeNull();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'bill.jpg' }));
    await waitFor(() =>
      expect(calls.some((c) => c.url.endsWith('/me/claims/c1/attachments/a1'))).toBe(true),
    );
    await user.click(screen.getByRole('button', { name: 'Remove bill.jpg' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true));
    unmount();

    wrap(<ClaimFiles claim={claim} base="/hr/claims/c1" />);
    expect(screen.getByRole('button', { name: 'bill.jpg' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove bill.jpg' })).toBeNull();
    expect(screen.queryByText('Add a file')).toBeNull();
  });
});
