import { PgnError } from './types';

export type Token =
  | { kind: 'comment'; text: string; line: number; col: number }
  | { kind: 'open'; line: number; col: number }
  | { kind: 'close'; line: number; col: number }
  | { kind: 'nag'; nag: number; line: number; col: number }
  | { kind: 'san'; san: string; line: number; col: number }
  | { kind: 'result'; result: '1-0' | '0-1' | '1/2-1/2' | '*'; line: number; col: number }
  | { kind: 'tag'; name: string; value: string; line: number; col: number };

const SUFFIX_NAGS: Record<string, number> = { '!': 1, '?': 2, '!!': 3, '??': 4, '!?': 5, '?!': 6 };
const RESULTS = new Set(['1-0', '0-1', '1/2-1/2', '*']);

/**
 * Tokenises PGN text (tag pairs + movetext) and records 1-based line/column for errors.
 * Handles {brace} and ;line comments, % escape lines, RAV parentheses, NAGs ($n and !? suffixes),
 * move numbers with or without a following space ("1.e4", "12...Nf6").
 */
export function tokenize(input: string): Token[] {
  const text = input.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const tokens: Token[] = [];
  let i = 0;
  let line = 1;
  let col = 1;

  const advance = (n: number) => {
    for (let k = 0; k < n; k++) {
      if (text[i] === '\n') { line++; col = 1; } else { col++; }
      i++;
    }
  };

  while (i < text.length) {
    const ch = text[i]!;
    if (/\s/.test(ch)) { advance(1); continue; }

    // % escape: whole line ignored when % is the first char on the line.
    if (ch === '%' && col === 1) {
      while (i < text.length && text[i] !== '\n') advance(1);
      continue;
    }
    const startLine = line, startCol = col;

    if (ch === '[') {
      const m = /^\[\s*([A-Za-z0-9_]+)\s+"((?:[^"\\]|\\.)*)"\s*\]/.exec(text.slice(i));
      if (!m) throw new PgnError('Malformed tag pair', startLine, startCol);
      tokens.push({ kind: 'tag', name: m[1]!, value: m[2]!.replace(/\\(.)/g, '$1'), line: startLine, col: startCol });
      advance(m[0].length);
      continue;
    }
    if (ch === '{') {
      const end = text.indexOf('}', i + 1);
      if (end < 0) throw new PgnError('Unclosed comment "{"', startLine, startCol);
      tokens.push({ kind: 'comment', text: text.slice(i + 1, end), line: startLine, col: startCol });
      advance(end - i + 1);
      continue;
    }
    if (ch === ';') {
      let end = text.indexOf('\n', i);
      if (end < 0) end = text.length;
      tokens.push({ kind: 'comment', text: text.slice(i + 1, end), line: startLine, col: startCol });
      advance(end - i);
      continue;
    }
    if (ch === '(') { tokens.push({ kind: 'open', line: startLine, col: startCol }); advance(1); continue; }
    if (ch === ')') { tokens.push({ kind: 'close', line: startLine, col: startCol }); advance(1); continue; }
    if (ch === '$') {
      const m = /^\$(\d+)/.exec(text.slice(i));
      if (!m) throw new PgnError('Malformed NAG', startLine, startCol);
      tokens.push({ kind: 'nag', nag: Number(m[1]), line: startLine, col: startCol });
      advance(m[0].length);
      continue;
    }

    // Symbol: read until delimiter.
    let j = i;
    while (j < text.length && !/[\s(){};[\]$]/.test(text[j]!)) j++;
    let word = text.slice(i, j);
    const wordLine = startLine;
    let wordCol = startCol;
    advance(j - i);

    if (RESULTS.has(word)) {
      tokens.push({ kind: 'result', result: word as '1-0', line: wordLine, col: wordCol });
      continue;
    }
    // Leading move number: "12." "12..." "12…", possibly glued to the SAN.
    const num = /^(\d+)(\.+|…)/.exec(word);
    if (num) {
      word = word.slice(num[0].length);
      wordCol += num[0].length;
      if (!word) continue;
    } else if (/^\d+$/.test(word)) {
      continue; // bare move number without dot (tolerated)
    }
    // Suffix annotations.
    const suf = /(!!|\?\?|!\?|\?!|!|\?)$/.exec(word);
    let nag: number | null = null;
    if (suf) { nag = SUFFIX_NAGS[suf[1]!]!; word = word.slice(0, -suf[1]!.length); }
    if (!word) {
      if (nag != null) tokens.push({ kind: 'nag', nag, line: wordLine, col: wordCol });
      continue;
    }
    // Normalise zero-castling.
    if (/^0-0-0[+#]?$/.test(word)) word = word.replace('0-0-0', 'O-O-O');
    else if (/^0-0[+#]?$/.test(word)) word = word.replace('0-0', 'O-O');
    tokens.push({ kind: 'san', san: word, line: wordLine, col: wordCol });
    if (nag != null) tokens.push({ kind: 'nag', nag, line: wordLine, col: wordCol });
  }
  return tokens;
}
