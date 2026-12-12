import { knowledgeReferenceMatches } from '../editor/markdown.js';
import { knowledgeReferenceLabel, resolveKnowledgeReference } from '../editor/knowledge-reference.js';
import { findDocumentSection } from '../workspace/sections.js';
import { isTerm } from '../workspace/terms.js';

// 只留短指纹，避免把整篇来源复制进每个词条或工作区设置。
function fingerprint(text) {
  let first = 2166136261;
  let second = 5381;
  for (let position = 0; position < text.length; position++) {
    const code = text.charCodeAt(position);
    first = Math.imul(first ^ code, 16777619);
    second = Math.imul(second, 33) ^ code;
  }
  return [text.length, first >>> 0, second >>> 0].join('.');
}

// 仅折叠指向词条的整页链接，其他 Markdown 原样参与比较。
export function sourceFingerprints(body, resolve) {
  const raw = body.trim().replace(/\r\n/g, '\n');
  const parts = [];
  let start = 0;
  for (const match of knowledgeReferenceMatches(raw)) {
    const link = resolveKnowledgeReference(match[1], resolve);
    if (!isTerm(link.page) || link.section) {
      continue;
    }
    parts.push(raw.slice(start, match.index), knowledgeReferenceLabel(link, link.page));
    start = match.index + match[0].length;
  }
  const original = fingerprint(raw);
  parts.push(raw.slice(start));
  return { fingerprint: original, textFingerprint: start ? fingerprint(parts.join('')) : original };
}

export function sameSource(previous, source) {
  if (previous.textFingerprint) {
    return previous.textFingerprint === source.textFingerprint;
  }
  return previous.fingerprint === source.fingerprint || previous.fingerprint === source.textFingerprint;
}

// 旧版只存原文指纹。必须匹配到当时的整页或小节，不能用最近一次修订代替。
export async function checkLegacySources(issues, host, signal) {
  const pending = new Map();
  for (const issue of issues) {
    if (issue.rule !== 'sourceChanged' || issue.previous.textFingerprint) {
      continue;
    }
    const id = issue.source.id;
    if (!pending.has(id)) {
      pending.set(id, new Map());
    }
    pending.get(id).set(issue.source.key, issue.source);
  }
  const matches = new Set();
  for (const [id, sources] of pending) {
    let revisions;
    try {
      revisions = await host.sourceHistory(id);
    } catch (error) {
      console.warn('来源历史读取失败，保留待复核提醒', id, error);
      continue;
    }
    if (signal?.aborted) {
      return issues;
    }
    for (const source of sources.values()) {
      for (const { body } of revisions) {
        const heading = source.section && findDocumentSection(body, source.section);
        if (source.section && !heading) {
          continue;
        }
        const text = heading ? body.slice(heading.from, heading.to) : body;
        const old = sourceFingerprints(text, host.resolve);
        if (old.textFingerprint === source.textFingerprint) {
          matches.add(JSON.stringify([source.key, old.fingerprint]));
        }
      }
    }
  }
  return issues.filter(issue => issue.rule !== 'sourceChanged' || issue.previous.textFingerprint ||
    !matches.has(JSON.stringify([issue.source.key, issue.previous.fingerprint])));
}
