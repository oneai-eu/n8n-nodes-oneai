/**
 * OpenAI retired the `gpt-image-1` family, and oneAI's own server default is still one of them,
 * so leaving the model out fails too. A saved or missing choice is replaced by this one.
 */
export const DEFAULT_IMAGE_MODEL = 'gpt-image-2';

const RETIRED_IMAGE_MODELS = new Set(['gpt-image-1', 'gpt-image-1-mini', 'gpt-image-1.5']);

export function usableImageModel(model: string | undefined): string {
	return model && !RETIRED_IMAGE_MODELS.has(model) ? model : DEFAULT_IMAGE_MODEL;
}
