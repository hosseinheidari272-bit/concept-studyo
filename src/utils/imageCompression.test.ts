import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeResizedDimensions,
  validateUploadFileSize,
  renameCompressedFile,
  MAX_IMAGE_DIMENSION,
  MAX_COMPRESSED_IMAGE_BYTES,
  MAX_NON_IMAGE_FILE_BYTES,
} from './imageCompression';

describe('Client-Side Image Compression & Upload Validation Helpers', () => {
  it('preserves dimensions when already within 1400px max bound', () => {
    const res = computeResizedDimensions(1200, 800);
    assert.deepEqual(res, { width: 1200, height: 800, wasResized: false });
  });

  it('scales landscape images down to max 1400px while preserving aspect ratio', () => {
    const res = computeResizedDimensions(2800, 1400);
    assert.deepEqual(res, { width: MAX_IMAGE_DIMENSION, height: 700, wasResized: true });
  });

  it('scales portrait images down to max 1400px while preserving aspect ratio', () => {
    const res = computeResizedDimensions(1050, 2100);
    assert.deepEqual(res, { width: 700, height: MAX_IMAGE_DIMENSION, wasResized: true });
  });

  it('validates compressed image and non-image file size caps accurately', () => {
    assert.equal(validateUploadFileSize(0, true).valid, false);
    assert.equal(validateUploadFileSize(-10, false).valid, false);

    assert.equal(validateUploadFileSize(350 * 1024, true).valid, true);
    assert.equal(validateUploadFileSize(MAX_COMPRESSED_IMAGE_BYTES, true).valid, true);
    const tooLargeImg = validateUploadFileSize(MAX_COMPRESSED_IMAGE_BYTES + 1, true);
    assert.equal(tooLargeImg.valid, false);
    assert.ok(tooLargeImg.error && tooLargeImg.error.includes('۲ مگابایت'));

    assert.equal(validateUploadFileSize(MAX_NON_IMAGE_FILE_BYTES, false).valid, true);
    const tooLargeFile = validateUploadFileSize(MAX_NON_IMAGE_FILE_BYTES + 1, false);
    assert.equal(tooLargeFile.valid, false);
    assert.ok(tooLargeFile.error && tooLargeFile.error.includes('۴.۵ مگابایت'));
  });

  it('renames compressed files with matching extension', () => {
    assert.equal(renameCompressedFile('receipt.png', 'image/webp'), 'receipt.webp');
    assert.equal(renameCompressedFile('photo.HEIC', 'image/jpeg'), 'photo.jpg');
    assert.equal(renameCompressedFile('noext', 'image/webp'), 'noext.webp');
  });
});
