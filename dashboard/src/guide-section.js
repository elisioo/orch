export function currentGuideSection(sectionTops, viewportHeight, atPageEnd) {
  if (atPageEnd) return sectionTops.length - 1;
  const readingLine = viewportHeight / 4;
  return Math.max(0, sectionTops.findLastIndex((top) => top <= readingLine));
}
