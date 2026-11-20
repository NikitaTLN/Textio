import { parse, renderHTML } from '@djot/djot';
import type { Render } from './registry';

export const render: Render = (source) => renderHTML(parse(source));
