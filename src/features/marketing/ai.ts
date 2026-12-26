/** Optional text-assist abstraction. No provider is wired; the template engine is the only generator. */
export interface AiTextProvider {
  readonly name: string;
  generateCaption(input: { facts: unknown; objective: string; locale: string }): Promise<string>;
}

export function getAiTextProvider(): { available: false; reason: string } {
  return { available: false, reason: "No AI text provider is configured. Captions are produced by deterministic templates from published facts." };
}
