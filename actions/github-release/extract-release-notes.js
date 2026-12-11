// Extracts one version's notes from a release notes Markdown file.
//
// Two layouts are supported:
//   1. One file per release:   "# KetPsi.Mediator 3.0.0" followed by the notes (the title must name the version).
//   2. A running changelog:    "## 3.0.2", "## 2.0.0 (unreleased)", ... ; the section of the version is taken
//                              and its subheadings are promoted one level, so "### Fixes" becomes "## Fixes".
'use strict';

const FENCE = /^\s*(```|~~~)/;
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Lines with their heading level (0 when not a heading or inside a code fence). */
function scan(markdown) {
  let inFence = false;
  return markdown.split('\n').map((text) => {
    if (FENCE.test(text)) {
      inFence = !inFence;
      return { text, level: 0 };
    }
    const m = !inFence && text.match(HEADING);
    return m ? { text, level: m[1].length, title: m[2] } : { text, level: 0 };
  });
}

function promote(lines, by) {
  if (by <= 0) return lines;
  return lines.map((l) => (l.level ? { ...l, text: '#'.repeat(Math.max(2, l.level - by)) + ' ' + l.title } : l));
}

function trimBlank(lines) {
  let start = 0;
  let end = lines.length;
  while (start < end && !lines[start].text.trim()) start++;
  while (end > start && !lines[end - 1].text.trim()) end--;
  return lines.slice(start, end);
}

/**
 * Returns the notes of `version` from `markdown`, or throws with a message that says what is wrong.
 */
function extractReleaseNotes(markdown, version) {
  const text = markdown.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const lines = scan(text);
  const v = escapeRegExp(version.replace(/^v/, ''));
  const versionHeading = new RegExp(`^v?${v}(?![0-9A-Za-z.-])`);
  const mentionsVersion = new RegExp(`(^|[^0-9A-Za-z.-])v?${v}(?![0-9A-Za-z-]|\\.[0-9A-Za-z])`);

  // 2. A section headed by the version.
  const sectionIndex = lines.findIndex((l) => l.level >= 2 && versionHeading.test(l.title));
  if (sectionIndex >= 0) {
    const level = lines[sectionIndex].level;
    let end = lines.findIndex((l, i) => i > sectionIndex && l.level && l.level <= level);
    if (end < 0) end = lines.length;
    const body = trimBlank(promote(lines.slice(sectionIndex + 1, end), level - 1));
    if (!body.length) throw new Error(`The "${lines[sectionIndex].title}" section is empty.`);
    return body.map((l) => l.text).join('\n') + '\n';
  }

  // 1. The whole file is about one release, named in its title.
  const titleIndex = lines.findIndex((l) => l.level === 1);
  if (titleIndex >= 0) {
    const title = lines[titleIndex].title;
    if (!mentionsVersion.test(title)) {
      throw new Error(`The release notes are titled "${title}", which does not name version ${version}. Update them before tagging.`);
    }
    const body = trimBlank(lines.slice(titleIndex + 1));
    if (!body.length) throw new Error(`The release notes for ${version} are empty.`);
    return body.map((l) => l.text).join('\n') + '\n';
  }

  throw new Error(`No "# <title> ${version}" title and no "## ${version}" section found.`);
}

module.exports = { extractReleaseNotes };
