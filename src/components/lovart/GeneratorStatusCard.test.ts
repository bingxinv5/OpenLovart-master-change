import { describe, expect, it } from 'vitest';
import { getGeneratorStatusState } from './GeneratorStatusCard';

describe('generation progress presentation', () => {
    it('keeps unknown upstream progress out of both the status card and button', () => {
        const state = getGeneratorStatusState({ kind: 'image', isSubmitting: false,
            isGeneratingTask: true, progress: 1, error: null, indeterminate: true });
        expect(state).toMatchObject({ tone: 'running', showProgress: false, progress: 0, buttonLabel: '生成中' });
    });

    it('shows the same actual percentage in the card and the button', () => {
        const state = getGeneratorStatusState({ kind: 'image', isSubmitting: false,
            isGeneratingTask: true, progress: 1, error: null });
        expect(state.progress).toBe(1);
        expect(state.buttonLabel).toBe('生成中 1%');
    });

    it('does not invent percentages while submitting or queued', () => {
        for (const isGeneratingTask of [false, true]) {
            expect(getGeneratorStatusState({ kind: 'image', isSubmitting: !isGeneratingTask,
                isGeneratingTask, progress: 0, error: null }).showProgress).toBe(false);
        }
    });
});
