export interface BusinessPromptSection {
  index: number;
  category: string;
  content: string;
}
export function splitBusinessPrompt(prompt: string, maxSectionChars?: number): BusinessPromptSection[];
export function structureBusinessPrompt(prompt: string): string;
export function personalizeBusinessPrompt(prompt: string, rawUsername: unknown): string;
