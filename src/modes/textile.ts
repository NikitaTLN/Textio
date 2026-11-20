import { StreamLanguage } from '@codemirror/language';
import { textile } from '@codemirror/legacy-modes/mode/textile';
import { highlighting } from '../syntax';

export default [StreamLanguage.define(textile), highlighting];
