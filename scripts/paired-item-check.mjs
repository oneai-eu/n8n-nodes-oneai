#!/usr/bin/env node
/**
 * paired-item-check — does every emitted row name the INPUT ITEM it actually came from?
 *
 * Usage:
 *   node scripts/paired-item-check.mjs            human-readable report
 *   node scripts/paired-item-check.mjs --json     machine-readable report on stdout
 *   node scripts/paired-item-check.mjs --verbose  also list every site that is clean
 *
 * Exit code: 0 = every `pairedItem` names the input item. 1 = at least one does not.
 * 2 = the extractor is broken (see "Vacuity guards") and every number above it is fiction.
 *
 * ---------------------------------------------------------------------------
 * WHY THIS FILE EXISTS, AND WHY IT RESOLVES SCOPES INSTEAD OF GREPPING
 * ---------------------------------------------------------------------------
 *
 * `pairedItem` is n8n's data-lineage mechanism: it says which input row an output row
 * descends from. Downstream it drives `$item()` expressions, the "linked items" panel and the
 * attribution of a failure to the row that caused it. A wrong `pairedItem` does not fail
 * loudly - it silently answers a different question, and points at input rows that may not
 * exist.
 *
 * On 2026-09-03 this node had `pairedItem` set in every single operation and pointing at the
 * wrong item, in 65 of 78 files:
 *
 *     export async function execute(this: IExecuteFunctions, index: number) {
 *         //                                                ^^^^^ the INPUT ITEM
 *         return this.helpers.returnJsonArray(rows).map((item, index) => ({
 *             //                                               ^^^^^ SHADOWS it
 *             ...item,
 *             pairedItem: { item: index },   // -> position in the RESPONSE
 *         }));
 *     }
 *
 * Input item 3 returning ten rows labelled them `{item: 0}` … `{item: 9}`: ten different
 * ancestors, most of which need not exist. The truthful labelling is ten times `{item: 3}`.
 *
 * 1. IT ASSERTS THE PROPERTY, NOT THE TOKEN.
 *    "`pairedItem` is set" is green on all 65 broken files. So is "`pairedItem: { item: index }`
 *    appears". The property that matters is *the identifier inside `pairedItem` resolves to the
 *    execute function's own item parameter, and not to a binding that shadows it* - which is a
 *    question about scopes, so this file resolves scopes. That is the entire reason it is 400
 *    lines instead of one `grep`.
 *
 * 2. THE VARIABLE IS NOT ALWAYS CALLED `index`, WHICH IS WHY A TOKEN CHECK IS NOT ENOUGH.
 *    `compliancePattern/list.operation.ts` carries the identical defect spelled
 *    `.map((item, i) => ({ pairedItem: { item: i } }))`. Every check written from the
 *    2026-09-03 finding - which recorded the three `{ item: i }` sites as *correct*, because
 *    it believed they were all in `router.ts` - is green on it. Two of those three are this
 *    defect wearing a different name. A scope resolver does not care what the binding is
 *    called.
 *
 * 3. IT HAS VACUITY GUARDS, AND THEY EXIT 2.
 *    A structural checker that stops matching reports "0 problems", which is indistinguishable
 *    from success and is how this repository has already been fooled twice. If the tree yields
 *    implausibly few operation files or `pairedItem` sites, or if any file's `execute` cannot
 *    be parsed, this exits 2 and says the extractor is broken rather than printing a clean
 *    table.
 *
 * ---------------------------------------------------------------------------
 * WHAT IT CHECKS
 * ---------------------------------------------------------------------------
 *
 * For every `nodes/OneAi/actions/<resource>/*.operation.ts` - dispatched or parked, because a
 * parked file is a live break the moment somebody uncomments it:
 *
 *   R1  `execute` takes an item-index parameter (the first parameter after the TypeScript
 *       `this` pseudo-parameter, typed `number`). Without one the function cannot name the
 *       input item at all.
 *   R2  the file emits at least one `pairedItem`. A row that carries no lineage is not
 *       "safe" - n8n falls back to guessing, and the guess is what R3 exists to stop.
 *   R3  every `pairedItem: { item: X }` site resolves X to that parameter - not to a
 *       `.map((item, index) => …)` callback parameter, not to a `const` of the same name, not
 *       to a numeric literal.
 *
 * A file may instead export `executeAll(this, items: INodeExecutionData[])`, the shape used by
 * an operation that runs ONCE for the whole input (it is dispatched from an explicit arm before
 * the router's item loop, so `.execute.call` never names it - see `dispatchedFiles`). Its one
 * output row descends from every input item, so R1 and R3 are replaced by:
 *
 *   R1' `executeAll` takes the input items array.
 *   R5  every `pairedItem` identifier is the INDEX (second) parameter of a `.map()` callback
 *       whose receiver is that array. This is deliberately the mirror image of R3 rather than
 *       an exemption from it: a callback index is the input item's index exactly when the thing
 *       mapped over is the input items, and a `.map` over the response rows produces identical
 *       source text and a fabricated lineage.
 *
 * `actions/router.ts` is checked under its own rule: its `pairedItem` must name the loop
 * variable that walks `this.getInputData()`. It is the one place in the tree that was right,
 * and nothing should be allowed to make it wrong.
 *
 * Dependency-free and plain ESM for the same reason as `drift-check.mjs`: this repository has
 * no committed lockfile and a fresh clone has no `node_modules`, and CI pins Node 22 where
 * type-stripping a `.ts` entry point is not dependable. A checker that quietly stops running
 * is worth less than no checker.
 */

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ACTIONS_DIR = join(ROOT, 'nodes', 'OneAi', 'actions');
const ROUTER_FILE = join(ACTIONS_DIR, 'router.ts');

/**
 * Vacuity guards. These are tripwires, not assertions: they are set well below the real
 * numbers so that a parser which has stopped matching trips them, while an honest change to
 * the tree does not. Legitimately dropping below one of them requires a conscious edit here.
 */
const FLOORS = {
	operationFiles: 40,
	pairedItemSites: 40,
	dispatchedFiles: 30,
};

const argv = process.argv.slice(2);
const AS_JSON = argv.includes('--json');
const VERBOSE = argv.includes('--verbose');

// ---------------------------------------------------------------------------
// Source scanning primitives - shared in spirit with drift-check.mjs
// ---------------------------------------------------------------------------

/**
 * Does the `/` at `i` open a REGEX LITERAL rather than a division?
 *
 * 🔴 This exists because of a real failure, not for completeness. `drift-check.mjs` states that
 * no regex literal in this tree begins with `/` followed by `/` or `*`, and treats every other
 * `/` as ordinary text - which is fine until a regex CONTAINS A QUOTE. Stage 2's RFC-4180 CSV
 * writer has `if (/["\r\n,]/.test(field))`, and that `"` put the scanner into string mode and
 * desynchronised every bracket after it. The checker reported `5 unbalanced bracket(s)` and
 * exited 2 - it failed closed, which is the vacuity guard working exactly as intended, but the
 * scanner still has to be able to read the file.
 *
 * The discrimination is the standard one: a `/` starts a regex when the previous significant
 * character cannot end an expression.
 */
function isRegexStart(src, i) {
	let j = i - 1;
	while (j >= 0 && /\s/.test(src[j])) j -= 1;
	if (j < 0) return true;
	const c = src[j];
	if ('(,=:[!&|?{};+-*%^~<>'.includes(c)) return true;
	// a keyword can be followed by a regex: `return /x/.test(s)`
	let k = j;
	while (k >= 0 && /[\w$]/.test(src[k])) k -= 1;
	const word = src.slice(k + 1, j + 1);
	return ['return', 'typeof', 'case', 'in', 'of', 'do', 'else', 'void', 'delete', 'instanceof', 'new', 'yield', 'await'].includes(word);
}

/** Index just past the regex literal starting at `i` (including flags), or -1. */
function readRegex(src, i) {
	let j = i + 1;
	let inClass = false;
	while (j < src.length) {
		const c = src[j];
		if (c === '\\') { j += 2; continue; }
		if (c === '\n') return -1; // a regex literal cannot span lines - it was division
		if (inClass) { if (c === ']') inClass = false; }
		else if (c === '[') inClass = true;
		else if (c === '/') { j += 1; while (j < src.length && /[a-z]/i.test(src[j])) j += 1; return j; }
		j += 1;
	}
	return -1;
}

/**
 * Remove `//` and block comments while leaving string and template literals intact.
 *
 * Line breaks are preserved so that every offset this file reports can still be turned into a
 * line number that matches the file on disk.
 */
function stripComments(src) {
	let out = '';
	let i = 0;
	const n = src.length;
	let quote = null;
	let braceDepth = 0;
	const templateStack = [];

	while (i < n) {
		const c = src[i];
		const next = src[i + 1];

		if (quote) {
			if (c === '\\') {
				out += c + (next ?? '');
				i += 2;
				continue;
			}
			if (quote === '`' && c === '$' && next === '{') {
				templateStack.push(braceDepth);
				quote = null;
				out += '${';
				i += 2;
				continue;
			}
			if (c === quote) {
				quote = null;
				out += c;
				i += 1;
				continue;
			}
			out += c;
			i += 1;
			continue;
		}

		if (c === '}' && templateStack.length > 0 && braceDepth === templateStack[templateStack.length - 1]) {
			templateStack.pop();
			quote = '`';
			out += c;
			i += 1;
			continue;
		}

		if (c === '{') braceDepth += 1;
		else if (c === '}') braceDepth -= 1;

		if (c === "'" || c === '"' || c === '`') {
			quote = c;
			out += c;
			i += 1;
			continue;
		}

		if (c === '/' && next !== '/' && next !== '*' && isRegexStart(src, i)) {
			const end = readRegex(src, i);
			if (end !== -1) { out += src.slice(i, end); i = end; continue; }
		}

		if (c === '/' && next === '/') {
			while (i < n && src[i] !== '\n') i += 1;
			continue;
		}

		if (c === '/' && next === '*') {
			i += 2;
			while (i < n && !(src[i] === '*' && src[i + 1] === '/')) {
				if (src[i] === '\n') out += '\n';
				i += 1;
			}
			i += 2;
			continue;
		}

		out += c;
		i += 1;
	}
	return out;
}

/**
 * Map every bracket in the source to its partner, in one pass, respecting strings and
 * template interpolation. Returns `{ open: Map(open -> close), close: Map(close -> open) }`.
 *
 * Both directions are needed: forward to find a function body, backward to find the parameter
 * list of an arrow function from its `=>`.
 */
function bracketMap(src) {
	const open = new Map();
	const close = new Map();
	const stack = [];
	let quote = null;
	let braceDepth = 0;
	const templateStack = [];

	for (let i = 0; i < src.length; i++) {
		const c = src[i];
		if (quote) {
			if (c === '\\') {
				i += 1;
				continue;
			}
			if (quote === '`' && c === '$' && src[i + 1] === '{') {
				templateStack.push(braceDepth);
				quote = null;
				i += 1;
				continue;
			}
			if (c === quote) quote = null;
			continue;
		}
		if (c === '}' && templateStack.length > 0 && braceDepth === templateStack[templateStack.length - 1]) {
			templateStack.pop();
			quote = '`';
			continue;
		}
		if (c === '{') braceDepth += 1;
		else if (c === '}') braceDepth -= 1;
		if (c === '/' && src[i + 1] !== '/' && src[i + 1] !== '*' && isRegexStart(src, i)) {
			const end = readRegex(src, i);
			if (end !== -1) { i = end - 1; continue; }
		}
		if (c === "'" || c === '"' || c === '`') {
			quote = c;
			continue;
		}
		if (c === '(' || c === '[' || c === '{') {
			stack.push(i);
			continue;
		}
		if (c === ')' || c === ']' || c === '}') {
			const from = stack.pop();
			if (from === undefined) continue;
			open.set(from, i);
			close.set(i, from);
		}
	}
	return { open, close, unbalanced: stack.length };
}

const IDENT_RE = /[A-Za-z_$][\w$]*/;

function lineOf(src, index) {
	let line = 1;
	for (let i = 0; i < index && i < src.length; i++) if (src[i] === '\n') line += 1;
	return line;
}

function skipSpaceForward(src, i) {
	while (i < src.length && /\s/.test(src[i])) i += 1;
	return i;
}

function skipSpaceBackward(src, i) {
	while (i >= 0 && /\s/.test(src[i])) i -= 1;
	return i;
}

/**
 * Split a parameter list and return the binding names it introduces.
 *
 * TypeScript's `this: IExecuteFunctions` is a type annotation, not a runtime parameter, and is
 * dropped here - it is never the item index, and leaving it in would make "the first
 * parameter" mean the wrong thing.
 */
function parseParams(inner) {
	const params = [];
	let depth = 0;
	let buf = '';
	let quote = null;
	for (let i = 0; i < inner.length; i++) {
		const c = inner[i];
		if (quote) {
			buf += c;
			if (c === '\\') {
				buf += inner[i + 1] ?? '';
				i += 1;
				continue;
			}
			if (c === quote) quote = null;
			continue;
		}
		if (c === "'" || c === '"' || c === '`') {
			quote = c;
			buf += c;
			continue;
		}
		if (c === '(' || c === '[' || c === '{' || c === '<') depth += 1;
		else if (c === ')' || c === ']' || c === '}' || c === '>') depth -= 1;
		if (depth === 0 && c === ',') {
			params.push(buf);
			buf = '';
			continue;
		}
		buf += c;
	}
	if (buf.trim()) params.push(buf);

	return params
		.map((p) => p.trim())
		.filter(Boolean)
		.map((p) => {
			const name = (p.match(/^([A-Za-z_$][\w$]*)/) ?? [])[1] ?? null;
			const type = p.includes(':') ? p.slice(p.indexOf(':') + 1).replace(/=.*$/, '').trim() : null;
			return { name, type, text: p };
		})
		.filter((p) => p.name !== null && p.name !== 'this');
}

/**
 * Every lexical scope in the file that can introduce a binding, as
 * `{ start, end, kind, params, declared }`.
 *
 * Two constructs open one: a `function` (its body braces) and an arrow `=>` (its body, which
 * may be a block, a parenthesised expression, or a bare expression). The bare-expression case
 * is the one that matters most here, because `.map((item, index) => ({ … }))` is exactly that
 * shape, and it is where the defect lives.
 */
function collectScopes(src, brackets, problems) {
	const scopes = [];

	// function declarations and expressions
	const fnRe = /\bfunction\b\s*\*?\s*([A-Za-z_$][\w$]*)?\s*(?=\()/g;
	let m;
	while ((m = fnRe.exec(src)) !== null) {
		const parenOpen = src.indexOf('(', m.index + m[0].length - 1);
		const parenClose = brackets.open.get(parenOpen);
		if (parenClose === undefined) {
			problems.push(`unbalanced parameter list for \`function\` at offset ${m.index}`);
			continue;
		}
		const bodyOpen = src.indexOf('{', parenClose);
		const bodyClose = bodyOpen === -1 ? undefined : brackets.open.get(bodyOpen);
		if (bodyOpen === -1 || bodyClose === undefined) {
			problems.push(`could not find the body of \`function\` at offset ${m.index}`);
			continue;
		}
		scopes.push({
			start: bodyOpen,
			end: bodyClose,
			kind: 'function',
			name: m[1] ?? '(anonymous)',
			paramsStart: parenOpen,
			params: parseParams(src.slice(parenOpen + 1, parenClose)),
			declared: new Map(),
		});
	}

	// arrow functions
	for (let i = 0; i < src.length - 1; i++) {
		if (src[i] !== '=' || src[i + 1] !== '>') continue;
		// `>=` and `=>` are distinguishable by the preceding character; a `=` before `>` is not
		// an arrow either (`>>=` does not occur here, but be conservative).
		if (src[i - 1] === '=' || src[i - 1] === '!' || src[i - 1] === '<' || src[i - 1] === '>') continue;

		let j = skipSpaceBackward(src, i - 1);
		let params = [];
		let paramsStart = j;

		if (src[j] === ')') {
			const parenOpen = brackets.close.get(j);
			if (parenOpen === undefined) {
				problems.push(`unbalanced arrow parameter list at offset ${j}`);
				continue;
			}
			paramsStart = parenOpen;
			params = parseParams(src.slice(parenOpen + 1, j));
		} else if (IDENT_RE.test(src[j] ?? '')) {
			// single identifier parameter without parentheses, or a return-type annotation.
			let k = j;
			while (k >= 0 && /[\w$]/.test(src[k])) k -= 1;
			const ident = src.slice(k + 1, j + 1);
			const before = skipSpaceBackward(src, k);
			if (src[before] === ':') {
				// `(x): Foo => …` - the real parameter list is the paren group before the `:`.
				const annotatedClose = skipSpaceBackward(src, before - 1);
				const parenOpen = brackets.close.get(annotatedClose);
				if (parenOpen === undefined) {
					problems.push(`could not read the annotated arrow parameter list at offset ${i}`);
					continue;
				}
				paramsStart = parenOpen;
				params = parseParams(src.slice(parenOpen + 1, annotatedClose));
			} else {
				paramsStart = k + 1;
				params = [{ name: ident, type: null, text: ident }];
			}
		} else {
			problems.push(
				`unrecognised arrow function parameter list before offset ${i} (saw ${JSON.stringify(src.slice(Math.max(0, i - 20), i + 2))})`,
			);
			continue;
		}

		// The body: a block, a parenthesised expression, or a bare expression that runs to the
		// end of the innermost bracket enclosing the arrow.
		const bodyStart = skipSpaceForward(src, i + 2);
		let bodyEnd;
		if (src[bodyStart] === '{' || src[bodyStart] === '(') {
			bodyEnd = brackets.open.get(bodyStart);
			if (bodyEnd === undefined) {
				problems.push(`unbalanced arrow body at offset ${bodyStart}`);
				continue;
			}
		} else {
			bodyEnd = enclosingBracketEnd(brackets, i) ?? src.length;
		}

		scopes.push({
			start: bodyStart,
			end: bodyEnd,
			kind: 'arrow',
			name: '(arrow)',
			paramsStart,
			params,
			declared: new Map(),
		});
	}

	// `const` / `let` / `var` bindings, attributed to the innermost scope containing them
	const declRe = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)/g;
	while ((m = declRe.exec(src)) !== null) {
		const owner = innermostScopeAt(scopes, m.index);
		if (owner) owner.declared.set(m[1], m.index);
	}

	// `for (let i = …)` puts its binding in the loop body, which the rule above already covers
	// because the loop head sits inside the enclosing function scope.

	return scopes.sort((a, b) => a.start - b.start);
}

/** The closing offset of the innermost bracket pair that contains `pos`. */
function enclosingBracketEnd(brackets, pos) {
	let best;
	for (const [open, close] of brackets.open) {
		if (open < pos && close > pos) {
			if (best === undefined || open > best.open) best = { open, close };
		}
	}
	return best?.close;
}

function innermostScopeAt(scopes, pos) {
	let best = null;
	for (const s of scopes) {
		if (s.start <= pos && pos <= s.end) {
			if (best === null || s.start > best.start) best = s;
		}
	}
	return best;
}

/**
 * Resolve `name` as seen from `pos`: the innermost enclosing scope that binds it, and how.
 * Returns `null` when nothing in the file binds it (an import, a global, or a typo).
 *
 * A `const`/`let` declared earlier in the scope wins over a parameter of the same name. In
 * straight-line code that combination is a SyntaxError, so the case this actually models is a
 * declaration inside a nested BLOCK - `if (…) { const index = 0; … }` - which really does
 * shadow the parameter. Block scopes are not tracked separately (telling a block apart from an
 * object literal without a real parser is the classic trap), so this deliberately errs towards
 * reporting: any local redeclaration of the identifier that `pairedItem` names is worth a
 * human look, and there is no legitimate reason for one.
 */
function resolveBinding(scopes, name, pos) {
	const enclosing = scopes
		.filter((s) => s.start <= pos && pos <= s.end)
		.sort((a, b) => b.start - a.start);
	for (const s of enclosing) {
		const declaredAt = s.declared.get(name);
		if (declaredAt !== undefined && declaredAt < pos) {
			return { scope: s, how: 'declaration', at: declaredAt };
		}
		const param = s.params.find((p) => p.name === name);
		if (param) return { scope: s, how: 'parameter', param };
		if (declaredAt !== undefined) return { scope: s, how: 'declaration', at: declaredAt };
	}
	return null;
}

/** The offset just past the value of a property, i.e. the next top-level `,` or closing bracket. */
function propertyValueEnd(src, from) {
	let depth = 0;
	for (let i = from; i < src.length; i++) {
		const c = src[i];
		if (c === '(' || c === '[' || c === '{') depth += 1;
		else if (c === ')' || c === ']' || c === '}') {
			if (depth === 0) return i;
			depth -= 1;
		} else if (c === ',' && depth === 0) return i;
	}
	return src.length;
}

/**
 * Every `pairedItem:` site in the file, with the text of its `item:` value.
 *
 * Two forms occur, and the second is why this is not one regex:
 *
 *     pairedItem: { item: index }                                 form 'object'
 *     pairedItem: items.map((_, itemIndex) => ({ item: itemIndex }))   form 'expression'
 *
 * The array form is legal - `pairedItem?: IPairedItemData | IPairedItemData[] | number` in
 * `n8n-workflow` - and it is the only honest lineage for an operation whose one output row
 * descends from every input item. Before this file understood it, such a site was reported as
 * "not followed by an object literal", which is an extractor error and exits 2. Silently
 * skipping it instead would have been worse: the site would have vanished from the counts.
 */
function findPairedItemSites(src, brackets, problems) {
	const sites = [];
	const re = /\bpairedItem\s*:/g;
	let m;
	while ((m = re.exec(src)) !== null) {
		const valueStart = skipSpaceForward(src, m.index + m[0].length);

		if (src[valueStart] === '{') {
			const objClose = brackets.open.get(valueStart);
			if (objClose === undefined) {
				problems.push(`unbalanced \`pairedItem\` object at offset ${valueStart}`);
				continue;
			}
			const inner = src.slice(valueStart + 1, objClose);
			const itemMatch = inner.match(/\bitem\s*:\s*([^,}]+)/);
			sites.push({
				at: m.index,
				// where the identifier itself sits, which is the position scopes are resolved from
				valueAt: itemMatch ? valueStart + 1 + itemMatch.index : m.index,
				value: itemMatch ? itemMatch[1].trim() : null,
				form: 'object',
				raw: src.slice(m.index, objClose + 1).replace(/\s+/g, ' '),
			});
			continue;
		}

		const end = propertyValueEnd(src, valueStart);
		const expr = src.slice(valueStart, end);
		const itemMatch = expr.match(/\bitem\s*:\s*([^,}]+)/);
		if (!itemMatch) {
			problems.push(
				`\`pairedItem\` at offset ${m.index} is neither an object literal nor an expression containing an \`item:\` key ` +
					`(saw ${JSON.stringify(expr.replace(/\s+/g, ' ').slice(0, 60))})`,
			);
			continue;
		}
		sites.push({
			at: m.index,
			valueAt: valueStart + itemMatch.index,
			value: itemMatch[1].trim(),
			form: 'expression',
			expr: expr.replace(/\s+/g, ' '),
			exprAt: valueStart,
			raw: src.slice(m.index, end).replace(/\s+/g, ' '),
		});
	}
	return sites;
}

/**
 * For an arrow that is the argument of a `.map(…)`, the identifier the `.map` was called on.
 * `items.map((_, itemIndex) => …)` -> `'items'`. Anything else -> `null`.
 *
 * This is what makes rule R5 a property rather than a token: an index from a callback is only
 * the input item's index when the thing being mapped over IS the input items array. A `.map`
 * over the API's response rows produces exactly the same source text and is exactly wrong.
 */
function mapReceiver(src, arrowScope) {
	let j = skipSpaceBackward(src, arrowScope.paramsStart - 1);
	if (src[j] !== '(') return null;
	j = skipSpaceBackward(src, j - 1);
	if (src.slice(j - 2, j + 1) !== 'map') return null;
	j = skipSpaceBackward(src, j - 3);
	if (src[j] !== '.') return null;
	j = skipSpaceBackward(src, j - 1);
	let k = j;
	while (k >= 0 && /[\w$]/.test(src[k])) k -= 1;
	const name = src.slice(k + 1, j + 1);
	return IDENT_RE.test(name) && name !== '' ? name : null;
}

// ---------------------------------------------------------------------------
// The rules
// ---------------------------------------------------------------------------

/**
 * Every `.ts` under `actions/`, at ANY depth.
 *
 * 🔴 This recurses because a flat listing was defeated twice. First by moving the shadowing
 * defect into a `helpers.ts` (closed by widening the glob from `*.operation.ts` to `*.ts`), then
 * by moving it one level deeper into `actions/<resource>/util/lineage.ts` - which a single
 * `readdirSync` per resource directory never opens. The site count stayed at 104 and the report
 * said `clean, exit 0` on genuinely wrong lineage. A rule that only looks where it expects the
 * defect is not a rule.
 */
function collectTsFiles(dir) {
	const found = [];
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const full = join(dir, entry.name);
		if (entry.isDirectory()) found.push(...collectTsFiles(full));
		else if (entry.name.endsWith('.ts')) found.push(full);
	}
	return found;
}

function listOperationFiles() {
	return collectTsFiles(ACTIONS_DIR)
		.filter((f) => f.endsWith('.operation.ts'))
		.sort();
}

/**
 * Every OTHER `.ts` under `actions/<resource>/` - `helpers.ts`, `providers.ts`, `index.ts`.
 *
 * 🔴 These exist in the checked set because of a hole found by mutation, not by design. An
 * earlier version scanned only `*.operation.ts`. Moving the shadowing defect into a
 * `helpers.ts`, while leaving one correct site behind in the operation file to satisfy R2,
 * produced `tsc` 0, drift 0 and `RESULT: clean, exit 0` on genuinely wrong lineage - a
 * confident green on a real defect, which is the exact failure this file exists to prevent.
 * Stage 2 is the change that introduced helper files, so the hole opened in the same run.
 */
function listHelperFiles() {
	return collectTsFiles(ACTIONS_DIR)
		.filter((f) => !f.endsWith('.operation.ts'))
		// `router.ts` lives here too and has its own rule (R4), which knows about the input-item
		// loop variable. Checking it as a helper as well reports its correct lineage as a fault.
		.filter((f) => f !== ROUTER_FILE)
		.sort();
}

/**
 * R6 - lineage emitted from a file that is not an operation.
 *
 * A helper has no `execute`, so R1 and R2 do not apply: a helper that emits no `pairedItem` is
 * simply not in the lineage business and is skipped. But if it DOES emit one, the identifier
 * still has to be a real input-item index, which here means a parameter of a named `function`
 * typed `number` - the shape a helper gets when the operation passes its own item index down.
 * A `.map()` callback parameter, a local declaration or a literal all fail, which is what makes
 * this a property and not a token.
 */
function checkHelperFile(filePath, problems) {
	const rel = relative(ROOT, filePath);
	const src = stripComments(readFileSync(filePath, 'utf8'));
	const brackets = bracketMap(src);
	if (brackets.unbalanced !== 0) {
		problems.push(`${rel}: ${brackets.unbalanced} unbalanced bracket(s) - the parser cannot be trusted here`);
		return null;
	}

	const sites = findPairedItemSites(src, brackets, problems);
	if (sites.length === 0) return null; // not in the lineage business

	const scopes = collectScopes(src, brackets, problems);
	const findings = [];

	for (const site of sites) {
		const line = lineOf(src, site.at);
		const identMatch = (site.value ?? '').match(/^([A-Za-z_$][\w$]*)$/);
		if (!identMatch) {
			findings.push({
				rule: 'R6',
				line,
				message: `\`pairedItem\` names \`${site.value}\`, which is not a plain identifier, so it cannot be an input-item index`,
			});
			continue;
		}
		const name = identMatch[1];
		const binding = resolveBinding(scopes, name, site.at);
		if (binding === null) {
			findings.push({
				rule: 'R6',
				line,
				message: `\`pairedItem\` names \`${name}\`, which nothing in this file binds`,
			});
			continue;
		}
		const okShape =
			binding.how === 'parameter' &&
			binding.scope.kind === 'function' &&
			(binding.param.type === null || binding.param.type === 'number');
		if (okShape) continue;

		const where =
			binding.how === 'parameter'
				? `a ${binding.scope.kind === 'arrow' ? 'callback' : 'function'} parameter introduced at line ${lineOf(src, binding.scope.paramsStart)}`
				: `a local declaration at line ${lineOf(src, binding.at)}`;
		findings.push({
			rule: 'R6',
			line,
			message:
				`\`pairedItem\` names \`${name}\`, which resolves to ${where} rather than to an item index passed into this helper ` +
				'- the row is labelled with its position in the RESPONSE, not the input item it came from',
		});
	}

	return { file: rel, findings, sites: sites.length };
}

/**
 * Which operations `router.ts` actually dispatches, so the report can split shipped from
 * parked. Comments are stripped first - that is what makes the 30 commented-out arms
 * disappear, and it is the whole reason this reads the router rather than the directory.
 *
 * The router's import alias need not match the directory it points at: `misc/` is imported as
 * `auth`, so `auth.checkAuth` has to be translated back to `misc.checkAuth` before it can be
 * matched to a file.
 */
function dispatchedFiles() {
	const src = stripComments(readFileSync(ROUTER_FILE, 'utf8'));

	const aliases = new Map();
	const importRe = /import\s+\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\s+'\.\/([A-Za-z_$][\w$]*)'/g;
	let m;
	while ((m = importRe.exec(src)) !== null) aliases.set(m[1], m[2]);

	// `.executeAll.call` is the once-per-execution dispatch shape used by an operation that runs
	// over the whole input rather than one item at a time. It is dispatched from an explicit arm
	// before the item loop, and matching only `.execute.call` here would have left such an
	// operation's `pairedItem` unchecked while this tool reported a clean surface.
	const called = new Set();
	const re = /\bawait\s+([A-Za-z_$][\w$]*)\.([A-Za-z_$][\w$]*)\.execute(?:All)?\.call\b/g;
	while ((m = re.exec(src)) !== null) {
		called.add(`${aliases.get(m[1]) ?? m[1]}.${m[2]}`);
	}
	return called;
}

/**
 * Map a `<resource>.<exportName>` pair from the router onto the file that exports it.
 *
 * The `index.ts` files use a two-step form - `import * as del from './delete.operation'`
 * followed by `export { create, del as delete, … }` - because `delete` is a reserved word.
 * An earlier version of this function looked for `export * as x from './y'`, matched nothing,
 * and labelled all 78 files "parked", which is a confident and entirely false statement of
 * exactly the kind this repository keeps being caught by. Hence the floor below.
 */
function exportTargets() {
	const map = new Map();
	for (const entry of readdirSync(ACTIONS_DIR, { withFileTypes: true })) {
		if (!entry.isDirectory()) continue;
		const indexFile = join(ACTIONS_DIR, entry.name, 'index.ts');
		if (!existsSync(indexFile)) continue;
		const src = stripComments(readFileSync(indexFile, 'utf8'));

		// local binding -> operation file
		const locals = new Map();
		const importRe = /import\s+\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\s+'\.\/([^']+)'/g;
		let m;
		while ((m = importRe.exec(src)) !== null) {
			locals.set(m[1], join(ACTIONS_DIR, entry.name, `${m[2]}.ts`));
		}

		// exported name (what the router says) -> local binding
		const exportRe = /export\s*\{([^}]*)\}/g;
		while ((m = exportRe.exec(src)) !== null) {
			for (const spec of m[1].split(',')) {
				const parts = spec.trim().split(/\s+as\s+/);
				if (parts.length === 0 || !parts[0]) continue;
				const local = parts[0].trim();
				const exported = (parts[1] ?? parts[0]).trim();
				const file = locals.get(local);
				if (file) map.set(`${entry.name}.${exported}`, file);
			}
		}

		// `export * as x from './y'` is not used here today, but cost nothing to support
		const starRe = /export\s+\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\s+'\.\/([^']+)'/g;
		while ((m = starRe.exec(src)) !== null) {
			map.set(`${entry.name}.${m[1]}`, join(ACTIONS_DIR, entry.name, `${m[2]}.ts`));
		}
	}
	return map;
}

function checkOperationFile(filePath, problems) {
	const rel = relative(ROOT, filePath);
	const raw = readFileSync(filePath, 'utf8');
	const src = stripComments(raw);
	const brackets = bracketMap(src);
	if (brackets.unbalanced !== 0) {
		problems.push(`${rel}: ${brackets.unbalanced} unbalanced bracket(s) - the parser cannot be trusted here`);
		return null;
	}

	const scopes = collectScopes(src, brackets, problems);

	// Two entry-point shapes ship. `execute(this, index)` runs once per input item and names that
	// item directly. `executeAll(this, items)` runs ONCE for the whole input - it cannot sit
	// inside the router's item loop - and its one output row descends from every input item, so
	// its lineage is an array built by mapping over the items array. Different shape, different
	// rule; what does not change is that the identifier must resolve to something that really is
	// an input-item index.
	const execMatch = src.match(/export\s+(?:async\s+)?function\s+(execute|executeAll)\s*(?=\()/);
	if (!execMatch) {
		problems.push(`${rel}: no \`export async function execute(\` or \`executeAll(\` found`);
		return null;
	}
	const execName = execMatch[1];
	const execScope = scopes.find((s) => s.kind === 'function' && s.name === execName);
	if (!execScope) {
		problems.push(`${rel}: \`${execName}\` was found but its scope could not be resolved`);
		return null;
	}
	const isAll = execName === 'executeAll';

	const findings = [];
	const itemParam = execScope.params[0] ?? null;

	// R1 - the entry point must take the parameter that lets it name input items at all
	if (itemParam === null) {
		findings.push({
			rule: 'R1',
			line: lineOf(src, execScope.paramsStart),
			message: isAll
				? '`executeAll` takes no input-items parameter, so nothing in this file can name an input item. ' +
					'Add `items: INodeExecutionData[]` after `this`.'
				: '`execute` takes no item-index parameter, so nothing in this file can name the input item. ' +
					'Add `index: number` after `this` and pass the router loop variable.',
		});
	} else if (isAll) {
		if (itemParam.type !== null && !/^INodeExecutionData\s*\[\]$/.test(itemParam.type)) {
			findings.push({
				rule: 'R1',
				line: lineOf(src, execScope.paramsStart),
				message: `\`executeAll\`'s first parameter after \`this\` is \`${itemParam.text}\`, which is not the input items (expected \`INodeExecutionData[]\`)`,
			});
		}
	} else if (itemParam.type !== null && itemParam.type !== 'number') {
		findings.push({
			rule: 'R1',
			line: lineOf(src, execScope.paramsStart),
			message: `\`execute\`'s first parameter after \`this\` is \`${itemParam.text}\`, which is not the item index (expected \`number\`)`,
		});
	}

	// R2 - the file must emit lineage at all
	const sites = findPairedItemSites(src, brackets, problems);
	// A retired operation only throws, so it has no rows to carry lineage. Named explicitly.
	const retired = src.includes("'oneAI removed changing a dataset schema'");
	if (sites.length === 0 && !retired) {
		findings.push({
			rule: 'R2',
			line: lineOf(src, execScope.start),
			message: 'no `pairedItem` is emitted, so every returned row carries no lineage',
		});
	}

	// R3 (`execute`) / R5 (`executeAll`) - every site must resolve to a real input-item index
	const rule = isAll ? 'R5' : 'R3';
	for (const site of sites) {
		const line = lineOf(src, site.at);
		if (site.value === null) {
			findings.push({ rule, line, message: `\`${site.raw}\` has no \`item:\` key` });
			continue;
		}
		const identMatch = site.value.match(/^([A-Za-z_$][\w$]*)$/);
		if (!identMatch) {
			findings.push({
				rule,
				line,
				message: `\`pairedItem\` names \`${site.value}\`, which is not a plain identifier, so it cannot be an input item index`,
			});
			continue;
		}
		const name = identMatch[1];
		if (itemParam === null) continue; // already reported by R1

		const binding = resolveBinding(scopes, name, site.valueAt);
		if (binding === null) {
			findings.push({
				rule,
				line,
				message: `\`pairedItem\` names \`${name}\`, which nothing in this file binds`,
			});
			continue;
		}

		if (isAll) {
			// R5 - the identifier must be the SECOND parameter (the index) of a `.map()` callback
			// whose receiver is `executeAll`'s own items array. Then, and only then, is it an
			// index into the input items. A `.map` over anything else - the response rows, a
			// derived array - yields identical-looking source and a fabricated lineage.
			if (binding.how !== 'parameter' || binding.scope.kind !== 'arrow') {
				findings.push({
					rule,
					line,
					message: `\`pairedItem\` names \`${name}\`, which is not a \`.map()\` callback parameter, so it cannot be an index into \`${itemParam.name}\``,
				});
				continue;
			}
			const receiver = mapReceiver(src, binding.scope);
			if (receiver !== itemParam.name) {
				findings.push({
					rule,
					line,
					message:
						`\`pairedItem\` names \`${name}\`, a callback parameter of \`.map()\` over ` +
						`${receiver === null ? 'something that is not a `.map()` call' : `\`${receiver}\``} - ` +
						`only an index into \`executeAll\`'s own \`${itemParam.name}\` names an input item`,
				});
				continue;
			}
			if (binding.scope.params.findIndex((p) => p.name === name) !== 1) {
				findings.push({
					rule,
					line,
					message: `\`pairedItem\` names \`${name}\`, which is not the index (second) parameter of the \`${itemParam.name}.map()\` callback`,
				});
				continue;
			}
			continue; // correct
		}

		if (binding.scope === execScope && binding.how === 'parameter' && binding.param.name === itemParam.name) {
			continue; // correct
		}
		const where =
			binding.how === 'parameter'
				? `a ${binding.scope.kind === 'arrow' ? 'callback' : 'function'} parameter introduced at line ${lineOf(src, binding.scope.paramsStart)}`
				: `a local declaration at line ${lineOf(src, binding.at)}`;
		findings.push({
			rule,
			line,
			message:
				`\`pairedItem\` names \`${name}\`, which resolves to ${where}, not to \`execute\`'s item parameter \`${itemParam.name}\` ` +
				'- the row is labelled with its position in the RESPONSE, not the input item it came from',
		});
	}

	return { file: rel, findings, sites: sites.length };
}

/**
 * `router.ts` gets its own rule: its `pairedItem` must name a real input item. It is the one
 * place that was already right on 2026-09-03 and the contrast is what makes the sweep safe.
 *
 * There are two legitimate sites now, and the second is why this resolves scopes instead of
 * comparing the site's text to the loop variable's name:
 *
 *   - inside the item loop, the `continueOnFail` fallback must name the loop variable;
 *   - in the pre-loop `executeAll` arm, whose operation runs once for the whole input, the
 *     fallback names ALL of them via `items.map((_, inputItem) => ({ item: inputItem }))`.
 *
 * A token comparison would have passed the second site for the wrong reason the moment its
 * callback parameter happened to be spelled `i` - the shadowing defect, reintroduced into the
 * one file that never had it, and green.
 */
function checkRouter(problems) {
	const rel = relative(ROOT, ROUTER_FILE);
	const src = stripComments(readFileSync(ROUTER_FILE, 'utf8'));
	const brackets = bracketMap(src);
	const scopes = collectScopes(src, brackets, problems);
	const findings = [];

	const loop = src.match(/for\s*\(\s*let\s+([A-Za-z_$][\w$]*)\s*=\s*0\s*;[^)]*\.length/);
	if (!loop) {
		problems.push(`${rel}: could not find the \`for\` loop over the input items`);
		return { file: rel, findings, sites: 0 };
	}
	const loopVar = loop[1];

	const itemsMatch = src.match(/const\s+([A-Za-z_$][\w$]*)\s*=\s*this\.getInputData\(\)/);
	if (!itemsMatch) {
		problems.push(`${rel}: could not find \`const <items> = this.getInputData()\``);
		return { file: rel, findings, sites: 0 };
	}
	const itemsVar = itemsMatch[1];

	const sites = findPairedItemSites(src, brackets, problems);
	if (sites.length === 0) {
		findings.push({
			rule: 'R4',
			line: lineOf(src, loop.index),
			message: 'the router emits no `pairedItem`, so a failed item is returned with no lineage',
		});
	}
	for (const site of sites) {
		const line = lineOf(src, site.at);
		const identMatch = (site.value ?? '').match(/^([A-Za-z_$][\w$]*)$/);
		if (!identMatch) {
			findings.push({
				rule: 'R4',
				line,
				message: `\`pairedItem\` names \`${site.value}\`, which is not a plain identifier`,
			});
			continue;
		}
		const name = identMatch[1];
		const binding = resolveBinding(scopes, name, site.valueAt);
		if (binding === null) {
			findings.push({
				rule: 'R4',
				line,
				message: `\`pairedItem\` names \`${name}\`, which nothing in this file binds`,
			});
			continue;
		}
		// the loop variable itself, resolved rather than string-matched
		if (binding.how === 'declaration' && name === loopVar) continue;
		// a `.map()` over the input items array: its index parameter IS an input item index
		if (binding.how === 'parameter' && binding.scope.kind === 'arrow') {
			const receiver = mapReceiver(src, binding.scope);
			if (receiver === itemsVar && binding.scope.params.findIndex((p) => p.name === name) === 1) {
				continue;
			}
			findings.push({
				rule: 'R4',
				line,
				message:
					`\`pairedItem\` names \`${name}\`, a callback parameter of \`.map()\` over ` +
					`${receiver === null ? 'something that is not a `.map()` call' : `\`${receiver}\``} - ` +
					`only the loop variable \`${loopVar}\` or an index into \`${itemsVar}\` names an input item`,
			});
			continue;
		}
		findings.push({
			rule: 'R4',
			line,
			message: `\`pairedItem\` names \`${name}\`, which is neither the input-item loop variable \`${loopVar}\` nor an index into \`${itemsVar}\``,
		});
	}
	return { file: rel, findings, sites: sites.length };
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

function main() {
	const problems = [];
	const files = listOperationFiles();
	const dispatched = dispatchedFiles();
	const targets = exportTargets();
	const dispatchedPaths = new Set();
	for (const key of dispatched) {
		const p = targets.get(key);
		if (p) dispatchedPaths.add(p);
	}

	const results = [];
	for (const f of files) {
		const r = checkOperationFile(f, problems);
		if (r) results.push({ ...r, dispatched: dispatchedPaths.has(f) });
	}
	const helpers = listHelperFiles();
	let helpersWithLineage = 0;
	for (const f of helpers) {
		const r = checkHelperFile(f, problems);
		if (r) {
			helpersWithLineage += 1;
			results.push({ ...r, dispatched: true });
		}
	}
	results.push({ ...checkRouter(problems), dispatched: true });

	const totalSites = results.reduce((n, r) => n + r.sites, 0);

	// Vacuity guards - a checker that has stopped matching must never print a clean table.
	if (files.length < FLOORS.operationFiles) {
		problems.push(
			`found only ${files.length} \`*.operation.ts\` file(s) under ${relative(ROOT, ACTIONS_DIR)}, below the floor of ${FLOORS.operationFiles}`,
		);
	}
	if (totalSites < FLOORS.pairedItemSites) {
		problems.push(
			`found only ${totalSites} \`pairedItem\` site(s), below the floor of ${FLOORS.pairedItemSites}`,
		);
	}
	if (dispatchedPaths.size < FLOORS.dispatchedFiles) {
		problems.push(
			`resolved only ${dispatchedPaths.size} of the router's ${dispatched.size} dispatched operation(s) onto a file, ` +
				`below the floor of ${FLOORS.dispatchedFiles} - the dispatched/parked split below would be a fabrication`,
		);
	}

	const failing = results.filter((r) => r.findings.length > 0);
	const findingCount = failing.reduce((n, r) => n + r.findings.length, 0);

	if (AS_JSON) {
		process.stdout.write(
			JSON.stringify(
				{
					extractorProblems: problems,
					operationFiles: files.length,
					dispatchedFiles: dispatchedPaths.size,
					pairedItemSites: totalSites,
					filesWithFindings: failing.length,
					findings: findingCount,
					results,
				},
				null,
				2,
			) + '\n',
		);
	} else {
		console.log('');
		console.log('oneAI n8n node - pairedItem lineage check');
		console.log('='.repeat(72));
		console.log(
			`  scanned     ${files.length} operation file(s) (${dispatchedPaths.size} dispatched, ${files.length - dispatchedPaths.size} parked) + router.ts`,
		);
		console.log(
			`  helpers     ${helpers.length} non-operation file(s) under actions/, ${helpersWithLineage} of them emitting \`pairedItem\``,
		);
		console.log(`  sites       ${totalSites} \`pairedItem\` expression(s) resolved against their scopes`);
		console.log('');

		if (problems.length > 0) {
			console.log('EXTRACTOR BROKEN - every number above is fiction');
			console.log('-'.repeat(72));
			for (const p of problems) console.log(`  ${p}`);
			console.log('');
			process.exit(2);
		}

		if (failing.length === 0) {
			console.log('  every `pairedItem` names the input item its row came from.');
		} else {
			console.log('FINDINGS');
			console.log('-'.repeat(72));
			for (const r of failing) {
				console.log(`  ${r.file}${r.dispatched ? '' : '  (parked - ships to nobody today)'}`);
				for (const f of r.findings) console.log(`    [${f.rule}] line ${f.line}: ${f.message}`);
				console.log('');
			}
		}

		if (VERBOSE) {
			console.log('CLEAN');
			console.log('-'.repeat(72));
			for (const r of results.filter((x) => x.findings.length === 0)) {
				console.log(`  ${r.file} (${r.sites} site(s))`);
			}
			console.log('');
		}

		console.log('='.repeat(72));
		if (findingCount === 0) {
			console.log('RESULT: clean.');
		} else {
			console.log(`RESULT: ${findingCount} finding(s) in ${failing.length} file(s).`);
		}
		console.log('');
	}

	if (problems.length > 0) process.exit(2);
	process.exit(findingCount === 0 ? 0 : 1);
}

main();
