import type { INodeProperties } from 'n8n-workflow';

import * as answerInput from './answerInput.operation';
import * as decide from './decide.operation';
import * as list from './list.operation';

export { answerInput, decide, list };

export const description: INodeProperties[] = [
	...answerInput.description,
	...decide.description,
	...list.description,
];
