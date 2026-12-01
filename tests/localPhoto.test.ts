import { describe, expect, it } from 'vitest';
import {
  MAX_PHOTO_BYTES,
  validatePhotoFile,
} from '@/lib/localPhoto';

describe('local photo validation', () => {
  it('accepts JPEG, PNG, WebP, HEIC and HEIF under 10 MB', () => {
    expect(validatePhotoFile({ type: 'image/jpeg', size: 1024 })).toBeNull();
    expect(validatePhotoFile({ type: 'IMAGE/JPEG', size: 1024 })).toBeNull();
    expect(validatePhotoFile({ type: 'image/png', size: 1024 })).toBeNull();
    expect(validatePhotoFile({ type: 'image/webp', size: 1024 })).toBeNull();
    expect(validatePhotoFile({ type: 'image/heic', size: 1024 })).toBeNull();
    expect(validatePhotoFile({ type: 'image/heif', size: 1024 })).toBeNull();
    expect(validatePhotoFile({ type: 'image/jpeg', size: MAX_PHOTO_BYTES })).toBeNull();
  });

  it('falls back to file extension only when MIME type is empty', () => {
    expect(validatePhotoFile({ type: '', size: 1024, name: 'IMG_001.JPG' })).toBeNull();
    expect(validatePhotoFile({ type: '', size: 1024, name: 'photo.HEIC' })).toBeNull();
    expect(validatePhotoFile({ type: '', size: 1024 })).toBe('invalid_type');
    expect(validatePhotoFile({ type: '', size: 1024, name: 'arquivo.pdf' })).toBe('invalid_type');
  });

  it('rejects unsupported formats and oversized files', () => {
    expect(validatePhotoFile({ type: 'image/svg+xml', size: 1024 })).toBe('invalid_type');
    expect(validatePhotoFile({ type: 'image/gif', size: 1024 })).toBe('invalid_type');
    expect(validatePhotoFile({ type: 'image/png', size: MAX_PHOTO_BYTES + 1 })).toBe(
      'too_large',
    );
    expect(validatePhotoFile({ type: 'image/png', size: 0 })).toBe('invalid_image');
  });
});
