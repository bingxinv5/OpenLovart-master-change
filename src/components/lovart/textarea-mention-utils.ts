export type TextareaSelection = {
    start: number;
    end: number;
};

export type TextareaMentionQuery = {
    start: number;
    end: number;
    query: string;
};

export type TextareaMentionQueryOptions = {
    requireWhitespacePrefix?: boolean;
    ignoredTokens?: string[];
};

export type TextareaTokenDeletion = {
    start: number;
    end: number;
    nextCaretOffset: number;
};

function clampSelection(value: string, selection: TextareaSelection): TextareaSelection {
    const safeStart = Math.max(0, Math.min(selection.start, value.length));
    const safeEnd = Math.max(0, Math.min(selection.end, value.length));

    return {
        start: Math.min(safeStart, safeEnd),
        end: Math.max(safeStart, safeEnd),
    };
}

function escapeTokenForRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function resolveTextareaMentionQuery(
    value: string,
    caretIndex: number,
    trigger = '@',
    options: TextareaMentionQueryOptions = {},
): TextareaMentionQuery | null {
    const safeCaret = Math.max(0, Math.min(caretIndex, value.length));
    const beforeCaret = value.slice(0, safeCaret);
    const triggerIndex = beforeCaret.lastIndexOf(trigger);
    if (triggerIndex < 0) {
        return null;
    }

    const prefix = triggerIndex === 0 ? '' : beforeCaret.charAt(triggerIndex - 1);
    const requireWhitespacePrefix = options.requireWhitespacePrefix ?? true;
    if (requireWhitespacePrefix && prefix && !/\s/.test(prefix)) {
        return null;
    }

    if (options.ignoredTokens?.some((token) => (
        token
        && value.startsWith(token, triggerIndex)
        && safeCaret > triggerIndex
        && safeCaret <= triggerIndex + token.length
    ))) {
        return null;
    }

    const query = beforeCaret.slice(triggerIndex + trigger.length);
    if (/\s/.test(query)) {
        return null;
    }

    return {
        start: triggerIndex,
        end: safeCaret,
        query,
    };
}

export function filterMentionSuggestions<T>(
    items: T[],
    query: TextareaMentionQuery | null,
    getSearchText: (item: T) => string,
): T[] {
    if (!query) {
        return [];
    }

    const normalizedQuery = query.query.trim().toLowerCase();
    return items.filter((item) => {
        if (!normalizedQuery) {
            return true;
        }

        return getSearchText(item).toLowerCase().includes(normalizedQuery);
    });
}

export function insertTextAtSelection(params: {
    value: string;
    selection: TextareaSelection;
    insertText: string;
    replaceRange?: TextareaSelection;
    ensureSpacing?: boolean;
}): { nextValue: string; nextSelection: TextareaSelection } {
    const { value, selection, insertText, replaceRange, ensureSpacing = false } = params;
    const activeRange = clampSelection(value, replaceRange ?? selection);
    const before = value.slice(0, activeRange.start);
    const after = value.slice(activeRange.end);
    let normalizedInsertText = insertText;

    if (ensureSpacing) {
        if (before && /\s$/.test(before)) {
            normalizedInsertText = normalizedInsertText.replace(/^\s+/, '');
        }

        if (after && /^\s/.test(after)) {
            normalizedInsertText = normalizedInsertText.replace(/\s+$/, '');
        }

        const prefix = before && !/\s$/.test(before) && !/^\s/.test(normalizedInsertText) ? ' ' : '';
        const suffix = after && !/^\s/.test(after) && !/\s$/.test(normalizedInsertText) ? ' ' : '';
        normalizedInsertText = `${prefix}${normalizedInsertText}${suffix}`;
    }

    const nextValue = `${before}${normalizedInsertText}${after}`;
    const nextCaret = before.length + normalizedInsertText.length;

    return {
        nextValue,
        nextSelection: {
            start: nextCaret,
            end: nextCaret,
        },
    };
}

export function resolveTokenDeletionRange(params: {
    value: string;
    tokens: string[];
    selectionOffset: number;
    key: 'Backspace' | 'Delete';
}): TextareaTokenDeletion | null {
    const { value, tokens, selectionOffset, key } = params;
    if (!value || tokens.length === 0) {
        return null;
    }

    const sortedTokens = [...tokens].sort((left, right) => right.length - left.length);
    for (const token of sortedTokens) {
        if (!token) {
            continue;
        }

        let searchStart = 0;
        while (searchStart < value.length) {
            const tokenStart = value.indexOf(token, searchStart);
            if (tokenStart < 0) {
                break;
            }

            const tokenEnd = tokenStart + token.length;
            let deletionEnd = tokenEnd;
            while (deletionEnd < value.length && value.charAt(deletionEnd) === ' ') {
                deletionEnd += 1;
            }
            const matchesBackspace = key === 'Backspace' && selectionOffset > tokenStart && selectionOffset <= deletionEnd;
            const matchesDelete = key === 'Delete' && selectionOffset === tokenStart;

            if (matchesBackspace || matchesDelete) {
                return {
                    start: tokenStart,
                    end: deletionEnd,
                    nextCaretOffset: tokenStart,
                };
            }

            searchStart = tokenEnd;
        }
    }

    return null;
}

export function resolveNewlineDeletionRange(params: {
    value: string;
    selectionOffset: number;
    key: 'Backspace' | 'Delete';
}): TextareaTokenDeletion | null {
    const { value, selectionOffset, key } = params;
    const safeOffset = Math.max(0, Math.min(selectionOffset, value.length));

    if (key === 'Backspace') {
        const newlineOffset = safeOffset - 1;
        if (newlineOffset >= 0 && value.charAt(newlineOffset) === '\n') {
            return {
                start: newlineOffset,
                end: safeOffset,
                nextCaretOffset: newlineOffset,
            };
        }
        return null;
    }

    if (safeOffset < value.length && value.charAt(safeOffset) === '\n') {
        return {
            start: safeOffset,
            end: safeOffset + 1,
            nextCaretOffset: safeOffset,
        };
    }

    return null;
}

export function normalizeMentionText(value: string): string {
    return value
        .replace(/\r\n?/g, '\n')
        .split('\n')
        .map((line) => line
            .replace(/[ \t]{2,}/g, ' ')
            .replace(/，\s*，/g, '，')
            .replace(/^[ \t]*[，,][ \t]*|[ \t]*[，,][ \t]*$/g, '')
            .trim())
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

export function replacePromptTokenMatches(
    value: string,
    pattern: RegExp,
    replacementForMatch: (match: RegExpMatchArray) => string | null,
): string {
    let result = value;
    const matches = [...value.matchAll(pattern)];

    for (let index = matches.length - 1; index >= 0; index -= 1) {
        const match = matches[index];
        const replacement = replacementForMatch(match);
        if (replacement === null || replacement === match[0]) {
            continue;
        }

        const start = match.index;
        const before = result.slice(0, start);
        const after = result.slice(start + match[0].length);
        if (replacement) {
            result = before + replacement + after;
            continue;
        }

        // Remove only the separator attached to this token. Other spacing, punctuation,
        // and blank lines belong to the user's prompt and must stay untouched.
        if (!before || before.endsWith('\n')) {
            result = before + after.replace(/^[ \t]*(?:\n)?/, '');
        } else if (/^[ \t]*\n/.test(after)) {
            result = before.replace(/[ \t]+$/, '') + after.replace(/^[ \t]+/, '');
        } else if (!after) {
            result = before.replace(/[ \t]+$/, '');
        } else if (/[ \t]$/.test(before) && /^[ \t]/.test(after)) {
            result = before + after.slice(1);
        } else {
            result = before + after;
        }
    }

    return result;
}

export function removeMentionToken(value: string, token: string): string {
    if (!token.trim()) {
        return value;
    }

    return replacePromptTokenMatches(value, new RegExp(`${escapeTokenForRegExp(token)}(?!\\d)`, 'g'), () => '');
}

export function removeMentionTokens(value: string, tokens: string[]): string {
    return tokens.reduce((nextValue, token) => removeMentionToken(nextValue, token), value);
}
