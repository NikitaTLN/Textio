import textile from 'textile-js';
import type { Render } from './registry';

export const render: Render = (source) => textile(source);
