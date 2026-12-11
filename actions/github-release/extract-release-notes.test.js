// node --test "actions/**/*.test.js"
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { extractReleaseNotes } = require('./extract-release-notes.js');

const changelog = `# Release Notes

## 3.0.2

Fixes the exporter.

### Fixes

- One.

\`\`\`md
## 3.0.1
not a heading inside a fence
\`\`\`

## 3.0.1 (2026-11-01)

Older.
`;

test('takes a version section and promotes its subheadings', () => {
  const notes = extractReleaseNotes(changelog, '3.0.2');
  assert.match(notes, /^Fixes the exporter\./);
  assert.match(notes, /^## Fixes$/m);
  assert.match(notes, /not a heading inside a fence/);
  assert.doesNotMatch(notes, /Older\./);
});

test('matches a section heading with a suffix and a v prefix on the tag', () => {
  assert.equal(extractReleaseNotes(changelog, 'v3.0.1'), 'Older.\n');
});

test('takes the whole file when its title names the version', () => {
  const notes = extractReleaseNotes('# KetPsi.Mediator 3.0.0\r\n\r\nChanges since 2.0.0.\r\n\r\n## Upgrade\r\n', '3.0.0');
  assert.equal(notes, 'Changes since 2.0.0.\n\n## Upgrade\n');
});

test('does not mistake a prerelease for its stable version', () => {
  assert.throws(() => extractReleaseNotes('# KetPsi.Results 2.0.0-preview.1\n\nText.\n', '2.0.0'), /does not name version 2\.0\.0/);
  assert.throws(() => extractReleaseNotes('# KetPsi.Results 2.0.0\n\nText.\n', '2.0.0-preview.1'), /does not name/);
});

test('fails on stale notes', () => {
  assert.throws(() => extractReleaseNotes(changelog, '4.0.0'), /does not name version 4\.0\.0/);
});

test('fails on an empty section', () => {
  assert.throws(() => extractReleaseNotes('## 1.0.0\n\n## 0.9.0\nx\n', '1.0.0'), /is empty/);
});
