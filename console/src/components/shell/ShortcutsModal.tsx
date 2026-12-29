import { Modal } from '../ui/Modal';

interface ShortcutRow {
  keys: string[];
  description: string;
}

const SHORTCUTS: { group: string; items: ShortcutRow[] }[] = [
  {
    group: 'Global',
    items: [
      { keys: ['Ctrl', 'K'], description: 'Open global search across Houses, Stacks, Chips, Clients, and Agents' },
      { keys: ['?'], description: 'Toggle this keyboard shortcuts reference' },
      { keys: ['Esc'], description: 'Close active modal, drawer, or menu' },
    ],
  },
  {
    group: 'Navigation',
    items: [
      { keys: ['g', 'o'], description: 'Go to Overview' },
      { keys: ['g', 'h'], description: 'Go to Houses' },
      { keys: ['g', 'c'], description: 'Go to Clients' },
      { keys: ['g', 'a'], description: 'Go to Agents' },
      { keys: ['g', 's'], description: 'Go to Settings' },
    ],
  },
];

export function ShortcutsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Keyboard shortcuts"
      subtitle="Quick navigation and actions across the HSC Console."
      maxWidthClass="max-w-md"
    >
      <div className="space-y-4">
        {SHORTCUTS.map((section) => (
          <div key={section.group} className="space-y-2">
            <h3 className="text-[11px] font-medium uppercase tracking-wider text-fg-tertiary">
              {section.group}
            </h3>
            <ul className="divide-y divide-border rounded-md border border-border bg-bg-subtle">
              {section.items.map((item) => (
                <li
                  key={item.description}
                  className="flex items-center justify-between gap-4 px-3 py-2.5 text-sm"
                >
                  <span className="text-fg-secondary">{item.description}</span>
                  <span className="flex shrink-0 items-center gap-1">
                    {item.keys.map((k) => (
                      <kbd
                        key={k}
                        className="rounded border border-border-strong bg-bg-surface px-1.5 py-0.5 font-mono text-[11px] font-medium text-fg"
                      >
                        {k}
                      </kbd>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Modal>
  );
}
