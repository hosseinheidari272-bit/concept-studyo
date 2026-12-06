/**
 * ============================================================================
 * CONCEPT STUDIO — Google Apps Script Drive Storage Bridge (DriveStorage.gs)
 * ============================================================================
 * Acts as a private, secret-protected file storage bridge between Cloudflare
 * Pages Functions and your 5TB Google Drive.
 *
 * SECURITY & ANTI-FILTERING:
 * - NEVER expose this Web App URL or Google Drive URLs to the frontend!
 * - Only Cloudflare Pages Functions calls this script using GAS_DRIVE_URL and
 *   GAS_DRIVE_SECRET.
 * - Files are organized automatically into:
 *     ConceptStudio_Storage/
 *       ├── ConceptStudio_Receipts/   (category = 'receipt')
 *       └── ConceptStudio_ChatMedia/  (category = 'chat')
 *
 * DEPLOYMENT STEPS IN GOOGLE APPS SCRIPT (script.google.com):
 * 1. Create a new project in Google Apps Script.
 * 2. Paste this entire file into Code.gs.
 * 3. Replace SECRET_TOKEN below with a strong random secret (32+ chars) and
 *    set the EXACT same value as GAS_DRIVE_SECRET in Cloudflare Pages env vars.
 * 4. Click "Deploy" -> "New deployment" -> Type: "Web app".
 *    - Execute as: "Me"
 *    - Who has access: "Anyone" (required so Cloudflare Workers can reach it;
 *      every request is strictly authenticated with SECRET_TOKEN).
 * 5. Copy the resulting Web App URL (ends with /exec) and set it as
 *    GAS_DRIVE_URL in Cloudflare Pages environment variables.
 * ============================================================================
 */

// >>> REQUIRED: Change this before deploying! Must match Cloudflare GAS_DRIVE_SECRET <<<
var SECRET_TOKEN = 'REPLACE_WITH_YOUR_STRONG_GAS_DRIVE_SECRET';

var ROOT_FOLDER_NAME = 'ConceptStudio_Storage';
var RECEIPTS_FOLDER_NAME = 'ConceptStudio_Receipts';
var CHAT_MEDIA_FOLDER_NAME = 'ConceptStudio_ChatMedia';
var MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB safety limit per file

/**
 * Helper: Build JSON ContentService response
 */
function jsonResponse(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * Helper: Constant-time string comparison to reduce timing leaks
 */
function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Helper: Find or create a folder by name inside a parent folder (or Drive root)
 */
function getOrCreateFolder(name, parentFolder) {
  var iterator = parentFolder
    ? parentFolder.getFoldersByName(name)
    : DriveApp.getFoldersByName(name);

  if (iterator.hasNext()) {
    return iterator.next();
  }
  return parentFolder ? parentFolder.createFolder(name) : DriveApp.createFolder(name);
}

/**
 * Helper: Resolve target subfolder for 'receipt' vs 'chat'
 */
function getCategoryFolder(category) {
  var root = getOrCreateFolder(ROOT_FOLDER_NAME, null);
  var subName = category === 'receipt' ? RECEIPTS_FOLDER_NAME : CHAT_MEDIA_FOLDER_NAME;
  return getOrCreateFolder(subName, root);
}

/**
 * Helper: Sanitize filename for Drive
 */
function sanitizeFileName(name) {
  var cleaned = String(name || 'file.bin')
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
    .trim();
  if (!cleaned) cleaned = 'file.bin';
  return cleaned.slice(0, 120);
}

/**
 * POST Handler: Upload file (Base64) or delete file
 * Expected JSON body:
 * {
 *   "secret": "...",
 *   "action": "upload",
 *   "category": "receipt" | "chat",
 *   "fileName": "receipt.webp",
 *   "mimeType": "image/webp",
 *   "base64": "<raw base64 without data: prefix>"
 * }
 */
function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse({ ok: false, error: 'Missing request body' });
    }

    var body = JSON.parse(e.postData.contents);
    if (!body || !safeEqual(String(body.secret || ''), SECRET_TOKEN)) {
      return jsonResponse({ ok: false, error: 'Unauthorized' });
    }

    var action = String(body.action || 'upload');

    if (action === 'upload') {
      var category = body.category === 'receipt' ? 'receipt' : 'chat';
      var base64Data = String(body.base64 || '');
      if (!base64Data) {
        return jsonResponse({ ok: false, error: 'Missing base64 file content' });
      }

      // Strip data URL prefix if accidentally included
      var commaIdx = base64Data.indexOf(',');
      if (commaIdx !== -1 && base64Data.indexOf('data:') === 0) {
        base64Data = base64Data.slice(commaIdx + 1);
      }

      var bytes = Utilities.base64Decode(base64Data);
      if (bytes.length > MAX_FILE_BYTES) {
        return jsonResponse({ ok: false, error: 'File exceeds maximum allowed size' });
      }

      var mimeType = String(body.mimeType || 'application/octet-stream').split(';')[0].trim();
      var safeName = sanitizeFileName(body.fileName || ('upload_' + new Date().getTime()));
      var prefixedName = new Date().toISOString().slice(0, 10) + '_' + safeName;

      var blob = Utilities.newBlob(bytes, mimeType, prefixedName);
      var folder = getCategoryFolder(category);
      var createdFile = folder.createFile(blob);

      return jsonResponse({
        ok: true,
        fileId: createdFile.getId(),
        fileName: createdFile.getName(),
        mimeType: createdFile.getMimeType() || mimeType,
        size: createdFile.getSize(),
        folder: folder.getName()
      });
    }

    if (action === 'delete') {
      var fileIdToDelete = String(body.fileId || '').trim();
      if (!fileIdToDelete || !/^[a-zA-Z0-9_-]{8,128}$/.test(fileIdToDelete)) {
        return jsonResponse({ ok: false, error: 'Invalid fileId' });
      }
      var targetFile = DriveApp.getFileById(fileIdToDelete);
      targetFile.setTrashed(true);
      return jsonResponse({ ok: true, deleted: true, fileId: fileIdToDelete });
    }

    return jsonResponse({ ok: false, error: 'Unsupported action' });
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: err && err.message ? String(err.message) : 'Drive storage error'
    });
  }
}

/**
 * GET Handler: Fetch file bytes as Base64 for Cloudflare Media Proxy
 * Query params:
 *   ?secret=...&fileId=<driveFileId>
 *   or ?secret=...&action=health
 */
function doGet(e) {
  try {
    var params = (e && e.parameter) ? e.parameter : {};
    if (!safeEqual(String(params.secret || ''), SECRET_TOKEN)) {
      return jsonResponse({ ok: false, error: 'Unauthorized' });
    }

    if (params.action === 'health') {
      // Ensure folders exist on health check
      getCategoryFolder('receipt');
      getCategoryFolder('chat');
      return jsonResponse({
        ok: true,
        service: 'ConceptStudio_DriveStorage',
        folders: [RECEIPTS_FOLDER_NAME, CHAT_MEDIA_FOLDER_NAME]
      });
    }

    var fileId = String(params.fileId || '').trim();
    if (!fileId || !/^[a-zA-Z0-9_-]{8,128}$/.test(fileId)) {
      return jsonResponse({ ok: false, error: 'Invalid fileId' });
    }

    var file = DriveApp.getFileById(fileId);
    if (file.isTrashed()) {
      return jsonResponse({ ok: false, error: 'File not found' });
    }

    var blob = file.getBlob();
    var bytes = blob.getBytes();
    var base64 = Utilities.base64Encode(bytes);

    return jsonResponse({
      ok: true,
      fileId: file.getId(),
      fileName: file.getName(),
      mimeType: file.getMimeType() || blob.getContentType() || 'application/octet-stream',
      size: bytes.length,
      base64: base64
    });
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: err && err.message ? String(err.message) : 'File retrieval failed'
    });
  }
}
