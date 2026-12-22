import type { INodeProperties } from 'n8n-workflow';

import * as getBindings from './getBindings.operation';
import * as runQuery from './runQuery.operation';
import * as runWrite from './runWrite.operation';

export { getBindings, runQuery, runWrite };

export const description: INodeProperties[] = [
	...getBindings.description,
	...runQuery.description,
	...runWrite.description,
];
