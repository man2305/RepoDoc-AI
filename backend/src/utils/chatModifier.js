function detectIntent(instruction) {
  const lower = instruction.toLowerCase();
  const endsWithQuestion = /\?\s*$/.test(instruction.trim());
  const qPatterns = /\b(what|how|why|which|where|when|who|can you|could you|tell me|explain|describe|summarize|list|show|give me|do we|does|is there|are there|is the|are the)\b/i;
  const modPatterns = /\b(add|remove|delete|replace|change|rename|reorder|move|put|shorten|rewrite|edit|update|make|fix|improve|expand|elaborate|add more|include|tone|style|formal|casual|friendl|professional)\b/i;

  // Explanatory questions may mention edit verbs (e.g. "How do I change auth?").
  // They must not trigger README modifications.
  if (/^\s*(?:what|how|why|which|where|when|who|explain|describe|summarize|trace|locate|find)\b/i.test(instruction)) return 'question';
  if (modPatterns.test(lower)) return 'modification';
  if (endsWithQuestion || qPatterns.test(lower)) return 'question';
  return 'modification';
}

// ============================================================
// README SECTION PARSING — send only the relevant section to the LLM
// ============================================================

function splitSections(readme) {
  const lines = readme.split('\n');
  const sections = [];
  let current = { title: 'Header', heading: null, content: [] };

  for (const line of lines) {
    const m = line.match(/^##\s+(.+)$/);
    if (m) {
      if (current.content.length > 0 || current.heading !== null) {
        sections.push(current);
      }
      current = { heading: line, title: m[1].trim().toLowerCase(), content: [line] };
    } else {
      current.content.push(line);
    }
  }
  if (current.content.length > 0) {
    sections.push(current);
  }
  return sections;
}

const STOP_WORDS = new Set([
  'add', 'remove', 'delete', 'the', 'a', 'an', 'to', 'in', 'for', 'and', 'of',
  'my', 'section', 'readme', 'this', 'that', 'from', 'with', 'me', 'please',
  'can', 'you', 'do', 'make', 'it', 'more', 'less', 'but', 'not', 'is', 'are',
  'should', 'would', 'could', 'will', 'new', 'about', 'into', 'out', 'up', 'down',
]);

function getInstructionKeywords(instruction) {
  return instruction
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length >= 3 && !STOP_WORDS.has(w));
}

function scoreSection(section, keywords) {
  const title = section.title.toLowerCase();
  const contentStart = section.content.slice(0, 8).join(' ').toLowerCase();
  let score = 0;
  for (const word of keywords) {
    if (title.includes(word)) score += 3;
    else if (contentStart.includes(word)) score += 1;
  }
  return score;
}

/**
 * Finds the single README section the instruction most likely targets.
 * Returns null when no clear target exists (then the full README is used).
 */
function findTargetSection(readme, instruction) {
  const keywords = getInstructionKeywords(instruction);
  if (keywords.length === 0) return null;

  const sections = splitSections(readme);
  let best = null;
  let bestScore = 0;

  for (const section of sections) {
    if (section.heading === null) continue;
    const score = scoreSection(section, keywords);
    if (score > bestScore) {
      bestScore = score;
      best = section;
    }
  }

  if (best && bestScore >= 3) return best;
  return null;
}

function applySectionChanges(readme, targetSection, newSectionText) {
  if (!targetSection || !targetSection.heading) return readme;
  const headingLine = targetSection.heading;

  const idx = readme.indexOf(headingLine);
  if (idx === -1) return readme;

  const afterHeading = idx + headingLine.length;
  const nextMatch = readme.slice(afterHeading).search(/^##\s/m);
  const end = nextMatch === -1 ? readme.length : afterHeading + nextMatch;

  const clean = newSectionText.replace(/\n+$/, '').trim();
  return readme.slice(0, idx) + clean + '\n\n' + readme.slice(end);
}

function removeSection(readme, targetSection) {
  if (!targetSection || !targetSection.heading) return readme;
  const headingLine = targetSection.heading;

  const idx = readme.indexOf(headingLine);
  if (idx === -1) return readme;

  const afterHeading = idx + headingLine.length;
  const nextMatch = readme.slice(afterHeading).search(/^##\s/m);
  const end = nextMatch === -1 ? readme.length : afterHeading + nextMatch;

  const before = readme.slice(0, idx).replace(/\n+$/, '');
  const after = readme.slice(end).replace(/^\n+/, '');

  if (before && after) return before + '\n\n' + after;
  return before || after || '';
}

const DELETE_VERBS = /\b(delete|remove|drop|erase|get rid of|take out)\b/i;
// Words that indicate the user is editing content INSIDE a section,
// not deleting the whole section.
const CONTENT_EDIT_HINT = /\b(words?|lines?|text|content|paragraphs?|sentences?|headings?|titles?|extras?|duplicates?|repeated|mentions?|parts?|bullets?|images?|screenshots?|colons?|spaces?|chars?|letters?|examples?|number|numbers|punctuation|formatting)\b/i;

function isSectionDeletion(instruction) {
  if (!DELETE_VERBS.test(instruction)) return false;
  if (!/\bsection\b/i.test(instruction)) return false;
  return !CONTENT_EDIT_HINT.test(instruction);
}

module.exports = {
  detectIntent,
  splitSections,
  findTargetSection,
  applySectionChanges,
  removeSection,
  isSectionDeletion,
};
