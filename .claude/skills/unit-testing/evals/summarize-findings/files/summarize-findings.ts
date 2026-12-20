export interface LLMProvider {
  complete(input: { system: string; prompt: string }): Promise<string>;
}

export interface Finding {
  file: string;
  line: number;
  severity: 'low' | 'medium' | 'high';
  message: string;
}

export interface FindingsSummary {
  headline: string;
  highCount: number;
  files: string[];
  generatedAt: string;
}

export async function summarizeFindings(
  llm: LLMProvider,
  findings: Finding[],
): Promise<FindingsSummary> {
  const files = [...new Set(findings.map((f) => f.file))].sort();
  const highCount = findings.filter((f) => f.severity === 'high').length;
  if (findings.length === 0) {
    return { headline: 'No findings', highCount: 0, files: [], generatedAt: new Date().toISOString() };
  }
  const prompt = findings
    .map((f) => `${f.severity.toUpperCase()} ${f.file}:${f.line} ${f.message}`)
    .join('\n');
  const headline = (
    await llm.complete({ system: 'Summarize these code review findings in one sentence.', prompt })
  ).trim();
  return { headline, highCount, files, generatedAt: new Date().toISOString() };
}
