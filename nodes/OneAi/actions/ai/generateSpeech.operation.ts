import type { IDataObject, IExecuteFunctions, INodeExecutionData, INodeProperties } from 'n8n-workflow';

import { oneAiApiRequestRaw } from '../../transport';

/**
 * The gateway only synthesizes raw PCM: 24 kHz, 16-bit signed little-endian,
 * mono. There is no container (no WAV/MP3 header), so downstream nodes that
 * expect a playable file must wrap or convert it first.
 */
const OUTPUT_MIME_TYPE = 'audio/pcm';
const OUTPUT_FILE_NAME = 'speech.pcm';

/**
 * oneAI's own speech models, keyed by language. Each speaks one language with its one fixed
 * voice; any other voice name is refused with a 400.
 */
const OWN_SPEECH = {
	de: { model: 'oneai-tts-de', voice: 'thorsten' },
	en: { model: 'oneai-tts-en', voice: 'kathleen' },
	es: { model: 'oneai-tts-es', voice: 'dave' },
	fr: { model: 'oneai-tts-fr', voice: 'siwis' },
	it: { model: 'oneai-tts-it', voice: 'paola' },
} as const;

/**
 * The former default. OpenAI shuts it down on 2027-01-06, so a saved value counts as "no model
 * chosen" and is replaced by oneAI's own model for the language.
 */
const RETIRED_MODEL = 'gpt-4o-mini-tts';

export const description: INodeProperties[] = [
	{
		displayName: 'Text',
		name: 'input',
		type: 'string',
		typeOptions: {
			rows: 4,
		},
		required: true,
		default: '',
		description: 'The text to synthesize into speech',
		displayOptions: {
			show: {
				resource: ['ai'],
				operation: ['generateSpeech'],
			},
		},
	},
	{
		displayName: 'Language',
		name: 'language',
		type: 'options',
		options: [
			{ name: 'English', value: 'en' },
			{ name: 'French', value: 'fr' },
			{ name: 'German', value: 'de' },
			{ name: 'Italian', value: 'it' },
			{ name: 'Spanish', value: 'es' },
		],
		default: 'de',
		description:
			'The language of the text. Picks the oneAI speech model and its voice, unless a custom Model is set.',
		displayOptions: {
			show: {
				resource: ['ai'],
				operation: ['generateSpeech'],
			},
		},
	},
	{
		displayName: 'Voice',
		name: 'voice',
		type: 'options',
		options: [
			{ name: 'Alloy', value: 'alloy' },
			{ name: 'Ash', value: 'ash' },
			{ name: 'Ballad', value: 'ballad' },
			{ name: 'Coral', value: 'coral' },
			{ name: 'Echo', value: 'echo' },
			{ name: 'Fable', value: 'fable' },
			{ name: 'Nova', value: 'nova' },
			{ name: 'Onyx', value: 'onyx' },
			{ name: 'Sage', value: 'sage' },
			{ name: 'Shimmer', value: 'shimmer' },
		],
		default: 'alloy',
		description:
			'Only used with a custom Model. The oneAI models each have one fixed voice, chosen by Language.',
		displayOptions: {
			show: {
				resource: ['ai'],
				operation: ['generateSpeech'],
			},
		},
	},
	{
		displayName: 'Put Output File in Field',
		name: 'binaryPropertyName',
		type: 'string',
		default: 'data',
		required: true,
		description: 'The binary property name to write the synthesized audio to',
		displayOptions: {
			show: {
				resource: ['ai'],
				operation: ['generateSpeech'],
			},
		},
	},
	{
		displayName: 'Additional Options',
		name: 'additionalOptions',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: {
			show: {
				resource: ['ai'],
				operation: ['generateSpeech'],
			},
		},
		options: [
			{
				displayName: 'Model',
				name: 'model',
				type: 'string',
				default: '',
				description:
					'A text-to-speech model to use instead of the one chosen by Language. Leave empty for oneAI\'s own models.',
			},
		],
	},
];

export async function execute(
	this: IExecuteFunctions,
	index: number,
): Promise<INodeExecutionData[]> {
	const input = this.getNodeParameter('input', index) as string;
	const language = this.getNodeParameter('language', index, 'de') as keyof typeof OWN_SPEECH;
	const binaryPropertyName = this.getNodeParameter('binaryPropertyName', index) as string;
	const additionalOptions = this.getNodeParameter('additionalOptions', index, {}) as {
		model?: string;
	};

	const customModel =
		additionalOptions.model && additionalOptions.model !== RETIRED_MODEL
			? additionalOptions.model
			: undefined;
	const own = customModel
		? Object.values(OWN_SPEECH).find((speech) => speech.model === customModel)
		: (OWN_SPEECH[language] ?? OWN_SPEECH.de);
	const voice = own ? own.voice : (this.getNodeParameter('voice', index) as string);

	const body: IDataObject = {
		model: customModel ?? own?.model,
		voice,
		input,
		response_format: 'pcm',
	};

	const audio = await oneAiApiRequestRaw.call(this, {
		method: 'POST',
		endpoint: '/api/openai/v1/audio/speech',
		body,
	});

	const binaryData = await this.helpers.prepareBinaryData(
		audio,
		OUTPUT_FILE_NAME,
		OUTPUT_MIME_TYPE,
	);

	return [
		{
			json: {
				model: body.model,
				voice,
				format: 'pcm',
				sampleRate: 24000,
				bitDepth: 16,
				channels: 1,
			},
			binary: { [binaryPropertyName]: binaryData },
			pairedItem: { item: index },
		},
	];
}
