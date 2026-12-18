const fileLine = 'File: [project-relative path]';

export const suggestions = {
  build: [
    ['Fix a bug', 'Fix [observed bug]. Expected behavior: [expected result].'],
    ['Add a test', 'Add a regression test for [behavior] covering [edge case].'],
    ['Change a function', 'Update [function name] to [desired behavior].'],
  ],
  design: [
    ['Adjust spacing', 'Adjust the spacing around [element] to [desired spacing].'],
    ['Fix mobile layout', 'At [viewport width], make [component] display [expected layout].'],
    ['Improve readability', 'Make [text or control] easier to read by changing [visual detail].'],
  ],
};

export function suggestionDraft(instruction) {
  return `${fileLine}\n${instruction}\nStart with this file. Follow a direct dependency or test only if needed.`;
}

const placeholders = [fileLine, ...Object.values(suggestions).flat().map(([, instruction]) => instruction)]
  .flatMap((line) => line.match(/\[[^\]]+\]/g));

export function hasUnfilledSuggestion(text) {
  return placeholders.some((placeholder) => text.includes(placeholder));
}

export function chatOptions(command, text, tier) {
  const options = tier ? { tier } : {};
  const file = text.match(/^File: ([^\r\n]+)(?:\r?\n|$)/)?.[1].trim();
  if (command === 'build' && file) options.files = [file];
  return options;
}
