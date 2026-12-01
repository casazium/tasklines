// F2 opens Edit text on a focused task (src/view.ts isEditTextKey): only the bare key, and never
// while typing in a field or choosing in a dropdown, where the key belongs to that control.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isEditTextKey, type EditKeyPress } from '../src/view.ts';

const press = (over: Partial<EditKeyPress> = {}): EditKeyPress => ({ key: 'F2', altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, tag: 'A', ...over });

test('F2 on a focused part of a task opens Edit text', () => {
	for (const [tag, type] of [['A', undefined], ['BUTTON', undefined], ['DIV', undefined], ['INPUT', 'checkbox']] as const) {
		assert.equal(isEditTextKey(press({ tag, type })), true, `${tag} ${type ?? ''}`);
	}
});

test('other keys do nothing', () => {
	for (const key of ['F1', 'F3', 'Enter', ' ', 'e', 'E', 'f2', 'Escape']) assert.equal(isEditTextKey(press({ key })), false, key);
});

test('F2 with a modifier is left to the user’s hotkeys', () => {
	for (const mod of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey'] as const) assert.equal(isEditTextKey(press({ [mod]: true })), false, mod);
});

test('F2 while typing or choosing belongs to that control', () => {
	assert.equal(isEditTextKey(press({ tag: 'INPUT', type: 'text' })), false, 'the text editor or a search box');
	assert.equal(isEditTextKey(press({ tag: 'INPUT', type: 'date' })), false, 'a date cell being edited');
	assert.equal(isEditTextKey(press({ tag: 'SELECT' })), false, 'a status or priority cell being edited');
	assert.equal(isEditTextKey(press({ tag: 'TEXTAREA' })), false);
});
