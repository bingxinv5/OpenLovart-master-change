import type { GifMetadata } from './gif-metadata';

export type ImageAnimationPlayback = 'preview' | 'auto' | 'play';
interface PlaybackRequest {
    metadata: GifMetadata;
    mode: ImageAnimationPlayback;
    priority: number;
    visible: boolean;
    scope: object | null;
    onChange: (playing: boolean) => void;
}

/** Budgets describe expanded frame pixels, independently of the compressed Blob cache. */
export class ImageAnimationPlaybackController {
    private requests = new Map<symbol, PlaybackRequest & { playing: boolean }>();
    private pausedScopes = new Set<object>();
    private pageVisible = true;

    constructor(private readonly maxPlaying = 2, private readonly maxDecodedBytes = 96 * 1024 * 1024) {}

    register(request: PlaybackRequest) {
        const id = Symbol();
        this.requests.set(id, { ...request, playing: false });
        this.reconcile();
        return {
            update: (patch: Partial<Pick<PlaybackRequest, 'mode' | 'priority' | 'visible'>>) => {
                const current = this.requests.get(id);
                if (!current) return;
                Object.assign(current, patch);
                this.reconcile();
            },
            release: () => {
                const current = this.requests.get(id);
                if (current?.playing) current.onChange(false);
                this.requests.delete(id);
                this.reconcile();
            },
        };
    }

    setScopePaused(scope: object, paused: boolean) {
        if (this.pausedScopes.has(scope) === paused) return;
        if (paused) this.pausedScopes.add(scope);
        else this.pausedScopes.delete(scope);
        this.reconcile();
    }

    setPageVisible(visible: boolean) {
        if (this.pageVisible === visible) return;
        this.pageVisible = visible;
        this.reconcile();
    }

    private reconcile() {
        const candidates = [...this.requests.entries()]
            .filter(([, value]) => this.pageVisible && value.visible && value.mode !== 'preview'
                && value.metadata.frameCount > 1 && (value.mode === 'play' || !value.scope || !this.pausedScopes.has(value.scope)))
            .sort((a, b) => Number(b[1].mode === 'play') - Number(a[1].mode === 'play') || b[1].priority - a[1].priority);
        const granted = new Set<symbol>();
        let bytes = 0;
        for (const [id, value] of candidates) {
            // An explicitly opened large preview plays alone, including files larger than the canvas budget.
            if (value.mode === 'play') { granted.add(id); break; }
            if (granted.size >= this.maxPlaying || bytes + value.metadata.decodedBytes > this.maxDecodedBytes) continue;
            granted.add(id);
            bytes += value.metadata.decodedBytes;
        }
        // Revoke first, so preemption never briefly exceeds the playback budget.
        for (const [id, value] of this.requests) {
            if (value.playing && !granted.has(id)) { value.playing = false; value.onChange(false); }
        }
        for (const id of granted) {
            const value = this.requests.get(id)!;
            if (!value.playing) { value.playing = true; value.onChange(true); }
        }
    }
}

export const imageAnimationPlayback = new ImageAnimationPlaybackController();

const motionRoots = new Map<HTMLElement, { users: number; dispose: () => void }>();
const ANIMATION_RESUME_DELAY_MS = 350;

/** A shared, input-driven subscription; pausing swaps image sources before the next paint. */
export function observeCanvasImageAnimationMotion(root: HTMLElement): () => void {
    let entry = motionRoots.get(root);
    if (!entry) {
        let pointerDown = false;
        let resumeTimer: ReturnType<typeof setTimeout> | undefined;
        const moving = () => pointerDown || root.dataset.isZooming === 'true'
            || root.dataset.isPanning === 'true' || root.dataset.isPanMotionActive === 'true';
        const pause = () => {
            clearTimeout(resumeTimer);
            imageAnimationPlayback.setScopePaused(root, true);
            resumeTimer = setTimeout(() => {
                if (!moving()) imageAnimationPlayback.setScopePaused(root, false);
            }, ANIMATION_RESUME_DELAY_MS);
        };
        const down = () => { pointerDown = true; pause(); };
        const up = () => { if (pointerDown) { pointerDown = false; pause(); } };
        const observer = new MutationObserver(pause);
        observer.observe(root, { attributes: true, attributeFilter: [
            'data-visual-scale', 'data-visual-pan-x', 'data-visual-pan-y',
            'data-is-zooming', 'data-is-panning', 'data-is-pan-motion-active',
        ] });
        root.addEventListener('wheel', pause, { capture: true, passive: true });
        root.addEventListener('pointerdown', down, true);
        window.addEventListener('pointerup', up, true);
        window.addEventListener('pointercancel', up, true);
        window.addEventListener('blur', up);
        if (moving()) pause();
        entry = { users: 0, dispose: () => {
            clearTimeout(resumeTimer);
            observer.disconnect();
            root.removeEventListener('wheel', pause, true);
            root.removeEventListener('pointerdown', down, true);
            window.removeEventListener('pointerup', up, true);
            window.removeEventListener('pointercancel', up, true);
            window.removeEventListener('blur', up);
            imageAnimationPlayback.setScopePaused(root, false);
        } };
        motionRoots.set(root, entry);
    }
    entry.users++;
    return () => {
        if (--entry.users === 0) { entry.dispose(); motionRoots.delete(root); }
    };
}
