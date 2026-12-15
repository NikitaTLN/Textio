import type { Command } from './formatting';

export interface ToolButton {
  id: string;
  label: string;
  /** The title of the action it runs. */
  action?: string;
  /** Shows a small menu instead. */
  opens?: 'headings' | 'table';
  /** Shown only in formats that have a way to write this. */
  command?: Command;
  /** What goes inside a 24 × 24 outline icon. */
  icon: string;
}

export interface ButtonGroup {
  title: string;
  /** The text buttons sit in the middle, and are put away in the view. */
  place: 'start' | 'text' | 'end';
  buttons: ToolButton[];
}

const write = (id: Command, label: string, action: string, icon: string): ToolButton => ({ id, label, action, command: id, icon });

/** Every button the toolbar can show, in order. `hiddenButtons` in the
    settings leaves some out. */
export const groups: ButtonGroup[] = [
  {
    title: 'Files',
    place: 'start',
    buttons: [
      { id: 'explorer', label: 'File explorer', action: 'Toggle File Explorer', icon: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>' },
      { id: 'new', label: 'New', action: 'New', icon: '<path d="M13 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9l-6-6v6h6M12 12v6M9 15h6"/>' },
      { id: 'open', label: 'Open', action: 'Open…', icon: '<path d="M3 18V6a1 1 0 0 1 1-1h5l2 3h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z"/>' },
      { id: 'save', label: 'Save', action: 'Save', icon: '<path d="M5 3h11l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM7 3v5h8V3M7 21v-7h10v7"/>' },
    ],
  },
  {
    title: 'Text',
    place: 'text',
    buttons: [
      { id: 'heading', label: 'Heading', opens: 'headings', command: 'heading1', icon: '<path d="M6 4v16M18 4v16M6 12h12"/>' },
      write('bold', 'Bold', 'Bold', '<path d="M7 4h6a4 4 0 0 1 0 8H7zM7 12h7a4 4 0 0 1 0 8H7z"/>'),
      write('italic', 'Italic', 'Italic', '<path d="M10 4h8M6 20h8M14.5 4l-5 16"/>'),
      write('strike', 'Strikethrough', 'Strikethrough', '<path d="M16 7c-.5-1.8-2-3-4.2-3C9.5 4 8 5.3 8 7.2c0 2 1.4 3 3.5 3.8M4 12h16M8 17c.5 1.8 2 3 4.2 3 2.3 0 3.8-1.3 3.8-3.2 0-.7-.2-1.3-.5-1.8"/>'),
      write('highlight', 'Highlight', 'Highlight', '<path d="m9 11-6 6v3h9l3-3M22 12l-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>'),
      write('code', 'Inline code', 'Inline Code', '<path d="m8 7-5 5 5 5M16 7l5 5-5 5"/>'),
      write('comment', 'Hidden comment', 'Hidden Comment', '<path d="M5 4h14a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-8l-5 4v-4H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z"/>'),
    ],
  },
  {
    title: 'Lists',
    place: 'text',
    buttons: [
      write('bullets', 'Bullet list', 'Bullet List', '<path d="M9 6h12M9 12h12M9 18h12"/><path stroke-width="2.5" d="M4 6h.01M4 12h.01M4 18h.01"/>'),
      write('numbers', 'Numbered list', 'Numbered List', '<path d="M11 6h10M11 12h10M11 18h10M4 4.5 5.5 4v5M4 9h3M4 15.5c0-1 .7-1.5 1.5-1.5s1.5.5 1.5 1.4c0 1.2-3 2.1-3 3.6h3"/>'),
      write('tasks', 'Task list', 'Task List', '<path d="m3 6.5 1.5 1.5 3-3.5M3 17l1.5 1.5 3-3.5M12 6h9M12 17h9"/>'),
      write('quote', 'Quote', 'Quote', '<path d="M4 5v14M9 7h12M9 12h12M9 17h7"/>'),
    ],
  },
  {
    title: 'Insert',
    place: 'text',
    buttons: [
      write('link', 'Link', 'Insert Link', '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>'),
      write('image', 'Image', 'Insert Image…', '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m21 16-5-5-9 9"/>'),
      { id: 'table', label: 'Table', opens: 'table', command: 'table', icon: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M12 4v16"/>' },
      write('codeblock', 'Code block', 'Insert Code Block', '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m10 9-3 3 3 3M14 9l3 3-3 3"/>'),
      write('math', 'Math', 'Insert Math', '<path d="M18 8V5H6l7 7-7 7h12v-3"/>'),
      write('callout', 'Callout', 'Insert Callout', '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>'),
      write('rule', 'Horizontal line', 'Insert Horizontal Line', '<path d="M3 12h18"/>'),
    ],
  },
  {
    title: 'App',
    place: 'end',
    buttons: [
      { id: 'find', label: 'Find', action: 'Find', icon: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>' },
      { id: 'zen', label: 'Zen mode', action: 'Toggle Zen Mode', icon: '<path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4"/>' },
      { id: 'settings', label: 'Settings', action: 'Settings', icon: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>' },
    ],
  },
];

/** A button's icon, drawn like the one that switches between edit and view. */
export const iconOf = (button: ToolButton): string => `<svg viewBox="0 0 24 24" aria-hidden="true">${button.icon}</svg>`;
