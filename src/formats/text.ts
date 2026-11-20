import { escapeHtml, type Render } from './registry';

export const render: Render = (source) => `<pre class="plain">${escapeHtml(source)}</pre>`;
