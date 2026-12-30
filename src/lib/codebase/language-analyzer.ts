import type { FileInventoryEntry, LanguageSummary } from "@/lib/codebase/types";

const IGNORED_FOR_PRIMARY = new Set([
  "JSON",
  "YAML",
  "TOML",
  "XML",
  "Markdown",
  "Dockerfile",
  "Makefile",
]);

export interface LanguageAnalysisResult {
  languages: LanguageSummary[];
  primaryLanguage: string | null;
  secondaryLanguages: string[];
  totalLinesAnalyzed: number | null;
}

/**
 * Analyzes programming languages across the file inventory.
 * Never invents line counts when file content was unavailable.
 */
export function analyzeLanguages(
  files: FileInventoryEntry[]
): LanguageAnalysisResult {
  const stats = new Map<
    string,
    {
      fileCount: number;
      lineCount: number;
      hasAnyLineCount: boolean;
      extensions: Set<string>;
    }
  >();

  let totalLanguageFiles = 0;
  let totalLines = 0;
  let hasAnyLinesGlobal = false;

  for (const file of files) {
    if (file.excluded || !file.language) continue;
    totalLanguageFiles += 1;

    let record = stats.get(file.language);
    if (!record) {
      record = {
        fileCount: 0,
        lineCount: 0,
        hasAnyLineCount: false,
        extensions: new Set(),
      };
      stats.set(file.language, record);
    }

    record.fileCount += 1;
    if (file.extension) record.extensions.add(`.${file.extension}`);
    if (file.lineCount !== null) {
      record.lineCount += file.lineCount;
      record.hasAnyLineCount = true;
      totalLines += file.lineCount;
      hasAnyLinesGlobal = true;
    }
  }

  const sorted = Array.from(stats.entries()).sort((a, b) => {
    const aIgnored = IGNORED_FOR_PRIMARY.has(a[0]);
    const bIgnored = IGNORED_FOR_PRIMARY.has(b[0]);
    if (aIgnored !== bIgnored) return aIgnored ? 1 : -1;
    if (b[1].fileCount !== a[1].fileCount) return b[1].fileCount - a[1].fileCount;
    return a[0].localeCompare(b[0]);
  });

  const codeSorted = sorted.filter(([lang]) => !IGNORED_FOR_PRIMARY.has(lang));
  const primaryLanguage = codeSorted[0]?.[0] ?? sorted[0]?.[0] ?? null;

  const secondaryLanguages = codeSorted
    .slice(1)
    .filter(([, data]) => data.fileCount > 0)
    .slice(0, 5)
    .map(([lang]) => lang);

  const languages: LanguageSummary[] = sorted.map(([language, data]) => ({
    language,
    fileCount: data.fileCount,
    lineCount: data.hasAnyLineCount ? data.lineCount : null,
    percentageByFiles:
      totalLanguageFiles > 0
        ? Math.round((data.fileCount / totalLanguageFiles) * 1000) / 10
        : 0,
    isPrimary: language === primaryLanguage,
    isSecondary: secondaryLanguages.includes(language),
    extensions: Array.from(data.extensions).sort(),
  }));

  return {
    languages,
    primaryLanguage,
    secondaryLanguages,
    totalLinesAnalyzed: hasAnyLinesGlobal ? totalLines : null,
  };
}
