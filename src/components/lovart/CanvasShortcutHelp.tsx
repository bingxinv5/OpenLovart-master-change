'use client';

import { Keyboard } from 'lucide-react';
import { CanvasUtilityDialog } from './CanvasUtilityDialog';
import { CANVAS_SHORTCUT_SECTIONS } from './canvas-shortcut-sections';

interface CanvasShortcutHelpProps {
    onClose: () => void;
}

export function CanvasShortcutHelp({ onClose }: CanvasShortcutHelpProps) {
    return (
        <CanvasUtilityDialog variant="shortcuts" title="快捷键总览" icon={Keyboard} onClose={onClose}>
            <div className="canvas-utility-scroll canvas-shortcut-scroll" role="region" aria-label="快捷键列表" tabIndex={0}>
                <CanvasShortcutList />
            </div>
        </CanvasUtilityDialog>
    );
}

export function CanvasShortcutList() {
    return (
        <div className="canvas-shortcut-columns">
            {CANVAS_SHORTCUT_SECTIONS.map((section) => (
                <section key={section.title} className="canvas-shortcut-group">
                    <h3>{section.title}</h3>
                    <dl>
                        {section.items.map((item) => (
                            <div key={item.keys} className="canvas-shortcut-row">
                                <dt>{item.label}</dt>
                                <dd><kbd className="canvas-utility-key">{item.keys}</kbd></dd>
                            </div>
                        ))}
                    </dl>
                </section>
            ))}
        </div>
    );
}
