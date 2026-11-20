import { convert } from '@asciidoctor/core';
import type { Render } from './registry';

export const render: Render = async (source) =>
  String(await convert(source, { safe: 'secure', standalone: false, attributes: { showtitle: true } }));
