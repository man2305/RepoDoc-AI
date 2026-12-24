'use strict';
const ABSTAIN = 'Insufficient repository evidence.';

function citationRanges(answer) {
  if (typeof answer !== 'string') return [];
  return Array.from(answer.matchAll(/([^\s`"'<>()[\],:*【】「」]+):L(\d+)-L(\d+)/g),
    match => ({ path: match[1], startLine: Number(match[2]), endLine: Number(match[3]) }));
}

// A model may cite the full retrieved range or a narrower range inside it.
function validateAnswer(answer, sources) {
  if (typeof answer !== 'string' || !answer.trim()) return { answer: ABSTAIN, valid: false };
  if (answer.trim() === ABSTAIN) return { answer: ABSTAIN, valid: true };
  const refs = citationRanges(answer);
  const allowed = sources.flatMap(source => citationRanges(source.ref));
  const valid = refs.length > 0 && refs.every(ref =>
    Number.isSafeInteger(ref.startLine) && Number.isSafeInteger(ref.endLine) &&
    ref.startLine > 0 && ref.startLine <= ref.endLine &&
    allowed.some(source => source.path === ref.path &&
      source.startLine <= ref.startLine && source.endLine >= ref.endLine));
  return { answer: valid ? answer : ABSTAIN, valid };
}
module.exports = { ABSTAIN, citationRanges, validateAnswer };
