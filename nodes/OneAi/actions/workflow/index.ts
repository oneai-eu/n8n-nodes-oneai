import type { INodeProperties } from 'n8n-workflow';

import * as cancelRun from './cancelRun.operation';
import * as get from './get.operation';
import * as getResult from './getResult.operation';
import * as getRun from './getRun.operation';
import * as getSpending from './getSpending.operation';
import * as list from './list.operation';
import * as listRuns from './listRuns.operation';
import * as run from './run.operation';
import * as setActive from './setActive.operation';
import * as setSpending from './setSpending.operation';

export {
	cancelRun,
	get,
	getResult,
	getRun,
	getSpending,
	list,
	listRuns,
	run,
	setActive,
	setSpending,
};

export const description: INodeProperties[] = [
	...cancelRun.description,
	...get.description,
	...getResult.description,
	...getRun.description,
	...getSpending.description,
	...list.description,
	...listRuns.description,
	...run.description,
	...setActive.description,
	...setSpending.description,
];
