import rehypeStringify from 'rehype-stringify';
import { unified } from 'unified';
import parse from 'uniorg-parse';
import toHtml from 'uniorg-rehype';
import type { Render } from './registry';

const processor = unified().use(parse).use(toHtml).use(rehypeStringify);

export const render: Render = async (source) => String(await processor.process(source));
