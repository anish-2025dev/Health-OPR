import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { detectType, safeFileName } from '../src/products/hrs/modules/hr-claims/attachments.js';
import { createStorage } from '../src/integrations/storage/index.js';
import { errorHandler } from '../src/core/middleware.js';

describe('claim files: type detection by content', () => {
  it('recognises JPEG, PNG, WebP and PDF by their first bytes only', () => {
    const pad = (b) => Buffer.concat([Buffer.from(b), Buffer.alloc(16)]);
    expect(detectType(pad([0xff, 0xd8, 0xff, 0xe1]))).toBe('image/jpeg');
    expect(detectType(pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('image/png');
    expect(detectType(Buffer.from('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp');
    expect(detectType(pad('%PDF-1.4'))).toBe('application/pdf');
    expect(detectType(pad('<svg onload=alert(1)>'))).toBeNull();
    expect(detectType(pad('MZ\x90\0'))).toBeNull(); // Windows executable
    expect(detectType(Buffer.alloc(3))).toBeNull();
  });

  it('builds safe display names with the extension of the detected type', () => {
    expect(safeFileName('Hospital bill (March).PNG', 'image/jpeg')).toBe('Hospital bill March.jpg');
    expect(safeFileName('../../x.pdf', 'application/pdf')).toBe('x.pdf');
    expect(safeFileName('', 'image/png')).toBe('document.png');
    expect(safeFileName('a'.repeat(300), 'image/png')).toHaveLength(84);
  });
});

describe('storage adapters', () => {
  it('is switched off (and says so) without configuration; local is development-only', async () => {
    const none = createStorage({ STORAGE_PROVIDER: '' });
    expect(none.provider).toBe('none');
    await expect(none.put('k', Buffer.from('x'), 'image/png')).rejects.toThrow(/not set/);
    expect(createStorage({ STORAGE_PROVIDER: 'local', APP_ENV: 'production' }).provider).toBe(
      'none',
    );
    expect(createStorage({ STORAGE_PROVIDER: 's3', S3_BUCKET: 'b' }).provider).toBe('none');
  });

  it('local storage round-trips a file and refuses keys outside its folder', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'hos-files-'));
    try {
      const s = createStorage({
        STORAGE_PROVIDER: 'local',
        APP_ENV: 'development',
        LOCAL_STORAGE_DIR: dir,
      });
      await s.put('org/claims/c/f', Buffer.from('hello'), 'application/pdf');
      expect(await s.get('org/claims/c/f')).toEqual({
        body: Buffer.from('hello'),
        contentType: 'application/pdf',
      });
      await expect(s.put('../escape', Buffer.from('x'), 'image/png')).rejects.toThrow(
        /invalid key/,
      );
      await s.remove('org/claims/c/f');
      await expect(s.get('org/claims/c/f')).rejects.toThrow();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('error handler', () => {
  it('answers 413 (not 500) when a body is larger than allowed', () => {
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    errorHandler({ type: 'entity.too.large' }, { id: 'r1', originalUrl: '/api/v1/x' }, res);
    expect(res.status).toHaveBeenCalledWith(413);
    expect(res.json.mock.calls[0][0].error.code).toBe('PAYLOAD_TOO_LARGE');
  });
});
