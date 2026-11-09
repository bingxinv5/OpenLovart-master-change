import { describe, expect, it, vi } from 'vitest';
import { ImageAnimationPlaybackController } from './image-animation-playback';

const metadata = { width: 100, height: 100, frameCount: 9, decodedBytes: 360000 };
const candidate = (onChange: (playing: boolean) => void = vi.fn()) => ({ metadata, onChange, mode: 'auto' as const, priority: 1, scope: null, visible: true });

describe('animation playback budgets', () => {
    it('limits concurrent playback and gives hovered images priority', () => {
        const controller = new ImageAnimationPlaybackController(2);
        const a = candidate(), b = candidate(), c = candidate();
        controller.register(a); controller.register(b);
        const third = controller.register(c);
        expect(c.onChange).not.toHaveBeenCalled();
        third.update({ priority: 2 });
        expect(c.onChange).toHaveBeenLastCalledWith(true);
        expect(b.onChange).toHaveBeenLastCalledWith(false);
        third.release();
        expect(b.onChange).toHaveBeenLastCalledWith(true);
    });

    it('budgets expanded pixels and permits an explicit large preview to play alone', () => {
        const controller = new ImageAnimationPlaybackController(2, metadata.decodedBytes);
        const a = candidate(), b = candidate(), large = candidate();
        controller.register(a); controller.register(b);
        expect(b.onChange).not.toHaveBeenCalled();
        const opened = controller.register({ ...large, metadata: { ...metadata, decodedBytes: 200000000 }, mode: 'play' });
        expect(a.onChange).toHaveBeenLastCalledWith(false);
        expect(large.onChange).toHaveBeenLastCalledWith(true);
        opened.release();
        expect(a.onChange).toHaveBeenLastCalledWith(true);
    });

    it('suspends canvas motion, background pages, offscreen images and preview-only thumbnails', () => {
        const controller = new ImageAnimationPlaybackController();
        const scope = {}, a = candidate(), thumb = candidate();
        const first = controller.register({ ...a, scope });
        controller.register({ ...thumb, mode: 'preview' });
        expect(a.onChange).toHaveBeenLastCalledWith(true);
        controller.setScopePaused(scope, true);
        expect(a.onChange).toHaveBeenLastCalledWith(false);
        controller.setScopePaused(scope, false);
        expect(a.onChange).toHaveBeenLastCalledWith(true);
        controller.setPageVisible(false);
        expect(a.onChange).toHaveBeenLastCalledWith(false);
        controller.setPageVisible(true);
        first.update({ visible: false });
        expect(a.onChange).toHaveBeenLastCalledWith(false);
        expect(thumb.onChange).not.toHaveBeenCalled();
    });

    it('revokes before granting and ignores released registrations', () => {
        const controller = new ImageAnimationPlaybackController(1);
        const events: string[] = [];
        const a = controller.register(candidate(v => events.push(`a:${v}`)));
        const b = controller.register({ ...candidate(v => events.push(`b:${v}`)), priority: 2 });
        expect(events).toEqual(['a:true', 'a:false', 'b:true']);
        a.release(); a.update({ visible: true }); a.release(); b.release();
        expect(events).toEqual(['a:true', 'a:false', 'b:true', 'b:false']);
    });
});
