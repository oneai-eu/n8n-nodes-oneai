import type { INodeProperties } from 'n8n-workflow';

import * as cancelRun from './cancelRun.operation';
import * as getResult from './getResult.operation';
import * as getRun from './getRun.operation';
import * as list from './list.operation';
import * as listRuns from './listRuns.operation';
import * as run from './run.operation';

export { cancelRun, getResult, getRun, list, listRuns, run };

export const description: INodeProperties[] = [
	...cancelRun.description,
	...getResult.description,
	...getRun.description,
	...list.description,
	...listRuns.description,
	...run.description,
];
