import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canUserSendCodeWidget,
  parseCombinedCodeInput,
  sanitizeAndValidateCodeWidget,
  buildSandboxedWidgetSrcDoc,
  CODE_WIDGET_TEMPLATES,
} from './codeWidgetUtils';

test('canUserSendCodeWidget allows admin by default and blocks users unless enabled by admin', () => {
  assert.equal(canUserSendCodeWidget({ role: 'admin' }), true);
  assert.equal(canUserSendCodeWidget({ role: 'client' }), false);
  assert.equal(canUserSendCodeWidget({ role: 'guest' }), false);
  assert.equal(canUserSendCodeWidget({ role: 'client', threadAllowUserCode: true }), true);
  assert.equal(canUserSendCodeWidget({ role: 'client', userCodeWidgetEnabled: true }), true);
  assert.equal(canUserSendCodeWidget({ role: 'guest', globalAllowUserCode: true }), true);
});

test('parseCombinedCodeInput extracts inline <style> and <script> blocks from combined HTML', () => {
  const combined = `
    <style>.tbl { color: #10b981; }</style>
    <table class="tbl"><tr><td>ردیف ۱</td></tr></table>
    <script>console.log('ready');</script>
  `;
  const parsed = parseCombinedCodeInput(combined, 'td { padding: 8px; }', 'var x = 1;');
  assert.ok(parsed.html.includes('<table class="tbl">'));
  assert.equal(parsed.html.includes('<style>'), false);
  assert.equal(parsed.html.includes('<script>'), false);
  assert.ok(parsed.css.includes('.tbl { color: #10b981; }'));
  assert.ok(parsed.css.includes('td { padding: 8px; }'));
  assert.ok(parsed.js.includes("console.log('ready');"));
  assert.ok(parsed.js.includes('var x = 1;'));
});

test('sanitizeAndValidateCodeWidget neutralizes parent/cookie/storage access and nested iframes', () => {
  const res = sanitizeAndValidateCodeWidget({
    title: 'جدول تستی',
    html: '<div>سلام</div><iframe src="https://evil.example.com"></iframe>',
    css: 'body { color: white; }</style><script>alert(1)</script>',
    js: 'const c = document.cookie; const s = localStorage.getItem("tok"); window.top.location = "https://evil.com";',
  });
  assert.equal(res.valid, true);
  assert.ok(res.widget);
  assert.equal(res.widget.html.includes('<iframe'), false);
  assert.equal(res.widget.css?.includes('</style>'), false);
  assert.equal(res.widget.js?.includes('document.cookie'), false);
  assert.equal(res.widget.js?.includes('localStorage'), false);
  assert.equal(res.widget.js?.includes('window.top'), false);
});

test('buildSandboxedWidgetSrcDoc generates strict CSP and auto-resize observer', () => {
  const tpl = CODE_WIDGET_TEMPLATES[0];
  const srcDoc = buildSandboxedWidgetSrcDoc(tpl, 'wdg_test_1');
  assert.ok(srcDoc.includes("connect-src 'none'"));
  assert.ok(srcDoc.includes("frame-src 'none'"));
  assert.ok(srcDoc.includes('CS_WIDGET_RESIZE'));
  assert.ok(srcDoc.includes(tpl.html));
});
