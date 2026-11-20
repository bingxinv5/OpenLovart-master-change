'use client';

import { isGeekNowImage26Model, resolveGeekNowImageQuality } from '@/lib/geeknow-image';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { Check, Command, Eye, EyeOff, Film, HardDrive, ImageIcon, Keyboard, LayoutGrid, MessageSquareText, Server, Sparkles, User as UserIcon, X, type LucideIcon } from 'lucide-react';
import { useUser } from '@/lib/mock-clerk';
import {
    clearApiSettings,
    getApiSettings,
    saveApiSettings,
    type AiFeatureId,
    type ApiFeatureSettings,
} from '@/lib/api-settings';
import { AI_PROVIDER_OPTIONS, isLocalImageProvider, normalizeAiProviderId } from '@/lib/ai-providers';
import {
    clearCdnCacheDirectory,
    getCdnCacheSettings,
    resetCdnCacheDirectory,
    saveCdnCacheDirectory,
    type CdnCacheSettings,
} from '@/lib/cache-settings';
import {
    getUpscaleServiceSettings,
    resetUpscaleServiceBaseUrl,
    saveUpscaleServiceBaseUrl,
    type UpscaleServiceSettings,
} from '@/lib/upscale-service-settings';
import {
    DEFAULT_WORKBENCH_SETTINGS,
    getAutoSaveDirectoryHandle,
    getImageDefaultsForProvider,
    getVideoDefaultsForProvider,
    getStorageEstimateInfo,
    getWorkbenchSettings,
    hasDirectoryPickerSupport,
    requestAutoSaveDirectoryHandle,
    requestPersistentStorage,
    saveWorkbenchSettings,
    setImageDefaultsForProvider,
    setVideoDefaultsForProvider,
    type ImageGenerationDefaults,
    type StorageEstimateInfo,
    type VideoGenerationDefaults,
    type WorkbenchSettings,
} from '@/lib/workbench-settings';
import {
    resolveOpenAiGptImageAspectRatio,
    resolveOpenAiGptImageQuality,
} from '@/lib/image-generation-models';
import {
    getImageModelOptionsForProvider,
    getVideoAspectRatioOptions,
    getVideoDurationOptions,
    getVideoModelOptionsForProvider,
    VIDEO_MODEL_LABELS,
    resolveImageGeneratorModelOptions,
    type ImageModel,
} from './generator-model-options';
import { CanvasCommandContent, type CanvasCommandAction } from './CanvasCommandPalette';
import { CanvasShortcutList } from './CanvasShortcutHelp';

type SettingsTab = 'workspace' | 'defaults' | 'commands' | 'shortcuts' | 'chatApi' | 'imageApi' | 'videoApi' | 'storage' | 'api' | 'account';

const settingsGroups: { label: string; tabs: { key: SettingsTab; label: string; icon: LucideIcon }[] }[] = [
    { label: '创作', tabs: [
        { key: 'workspace', label: '工作台', icon: LayoutGrid },
        { key: 'defaults', label: '生成默认值', icon: Sparkles },
    ] },
    { label: '画布工具', tabs: [
        { key: 'commands', label: '命令面板', icon: Command },
        { key: 'shortcuts', label: '快捷键总览', icon: Keyboard },
    ] },
    { label: '模型接入', tabs: [
        { key: 'chatApi', label: '聊天模型', icon: MessageSquareText },
        { key: 'imageApi', label: '图像模型', icon: ImageIcon },
        { key: 'videoApi', label: '视频模型', icon: Film },
    ] },
    { label: '管理', tabs: [
        { key: 'storage', label: '存储与缓存', icon: HardDrive },
        { key: 'api', label: '本机服务', icon: Server },
    ] },
];
const accountTab = { key: 'account', label: '账户' } as const;
const settingsTabs = [...settingsGroups.flatMap(({ tabs }) => tabs), accountTab];

type SettingsCenterContentProps = {
    mode?: 'dialog' | 'page';
    commandActions: CanvasCommandAction[];
    onClose?: () => void;
};

function formatBytes(bytes: number) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let value = bytes;
    let index = 0;
    while (value >= 1024 && index < units.length - 1) {
        value /= 1024;
        index += 1;
    }
    return `${value >= 100 || index === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[index]}`;
}

function SettingsSection({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <section className="canvas-settings-section">
            <h3 className="text-sm font-semibold">{title}</h3>
            <div className="space-y-2.5">{children}</div>
        </section>
    );
}

function LabeledField({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
    return (
        <label className="block">
            <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                <span className="text-xs font-medium">{label}</span>
                {hint && <span className="canvas-settings-note">{hint}</span>}
            </div>
            {children}
        </label>
    );
}

const settingsFieldClassName = 'canvas-settings-input canvas-settings-field w-full rounded-lg px-2.5 py-1.5 text-[13px] outline-none transition-colors';

function getErrorMessage(error: unknown) {
    return error instanceof Error ? error.message : '操作失败，请稍后重试';
}

export function SettingsCenterContent({ mode = 'dialog', commandActions, onClose }: SettingsCenterContentProps) {
    const { user } = useUser();
    const [activeTab, setActiveTab] = useState<SettingsTab>('workspace');
    const [featureApiSettings, setFeatureApiSettings] = useState<Record<AiFeatureId, ApiFeatureSettings>>(() => getApiSettings().featureSettings);
    const [revealedKeyFeature, setRevealedKeyFeature] = useState<AiFeatureId | null>(null);
    const [settings, setSettings] = useState<WorkbenchSettings>(() => getWorkbenchSettings());
    const [saved, setSaved] = useState(false);
    const [storageEstimate, setStorageEstimate] = useState<StorageEstimateInfo | null>(null);
    const [hasAutoSaveDirectory, setHasAutoSaveDirectory] = useState(false);
    const [cdnCacheSettings, setCdnCacheSettings] = useState<CdnCacheSettings | null>(null);
    const [cdnCacheDirectoryInput, setCdnCacheDirectoryInput] = useState('');
    const [cdnCacheLoading, setCdnCacheLoading] = useState(true);
    const [cdnCacheSaving, setCdnCacheSaving] = useState(false);
    const [cdnCacheClearing, setCdnCacheClearing] = useState(false);
    const [cdnCacheMessage, setCdnCacheMessage] = useState('');
    const [cdnCacheError, setCdnCacheError] = useState('');
    const [upscaleServiceSettings, setUpscaleServiceSettings] = useState<UpscaleServiceSettings | null>(null);
    const [upscaleServiceBaseUrlInput, setUpscaleServiceBaseUrlInput] = useState('');
    const [upscaleServiceLoading, setUpscaleServiceLoading] = useState(true);
    const [upscaleServiceSaving, setUpscaleServiceSaving] = useState(false);
    const [upscaleServiceRefreshing, setUpscaleServiceRefreshing] = useState(false);
    const [upscaleServiceMessage, setUpscaleServiceMessage] = useState('');
    const [upscaleServiceError, setUpscaleServiceError] = useState('');

    const applyCdnCacheSettings = (nextSettings: CdnCacheSettings) => {
        setCdnCacheSettings(nextSettings);
        setCdnCacheDirectoryInput(nextSettings.configuredDirectory ?? '');
    };

    const applyUpscaleServiceSettings = (nextSettings: UpscaleServiceSettings) => {
        setUpscaleServiceSettings(nextSettings);
        setUpscaleServiceBaseUrlInput(nextSettings.configuredBaseUrl ?? '');
    };

    const showSavedState = () => {
        setSaved(true);
        window.setTimeout(() => setSaved(false), 1800);
    };

    useEffect(() => {
        let isDisposed = false;

        void getStorageEstimateInfo().then((nextEstimate) => {
            if (!isDisposed) {
                setStorageEstimate(nextEstimate);
            }
        });

        void getAutoSaveDirectoryHandle().then((handle) => {
            if (!isDisposed) {
                setHasAutoSaveDirectory(!!handle);
            }
        });

        void getCdnCacheSettings()
            .then((nextSettings) => {
                if (isDisposed) return;
                applyCdnCacheSettings(nextSettings);
                setCdnCacheError('');
            })
            .catch((error: unknown) => {
                if (isDisposed) return;
                setCdnCacheError(getErrorMessage(error));
            })
            .finally(() => {
                if (!isDisposed) {
                    setCdnCacheLoading(false);
                }
            });

        void getUpscaleServiceSettings()
            .then((nextSettings) => {
                if (isDisposed) return;
                applyUpscaleServiceSettings(nextSettings);
                setUpscaleServiceError('');
            })
            .catch((error: unknown) => {
                if (isDisposed) return;
                setUpscaleServiceError(getErrorMessage(error));
            })
            .finally(() => {
                if (!isDisposed) {
                    setUpscaleServiceLoading(false);
                }
            });

        return () => {
            isDisposed = true;
        };
    }, []);

    const imageProviderId = featureApiSettings.image.providerId;
    const videoProviderId = featureApiSettings.video.providerId;
    const activeFeatureId: AiFeatureId | null = activeTab === 'chatApi'
        ? 'chat'
        : activeTab === 'imageApi'
            ? 'image'
            : activeTab === 'videoApi'
                ? 'video'
                : null;
    const activeFeatureSettings = activeFeatureId ? featureApiSettings[activeFeatureId] : null;
    const activeFeatureProvider = activeFeatureSettings
        ? AI_PROVIDER_OPTIONS.find((provider) => provider.id === activeFeatureSettings.providerId) || AI_PROVIDER_OPTIONS[0]
        : null;
    const activeImageDefaults = getImageDefaultsForProvider(settings, imageProviderId);
    const activeVideoDefaults = getVideoDefaultsForProvider(settings, videoProviderId);
    const imageDefaultModelOptions = getImageModelOptionsForProvider(imageProviderId);
    const videoDefaultModelOptions = getVideoModelOptionsForProvider(videoProviderId);
    const videoDefaultAspectRatioOptions = getVideoAspectRatioOptions(activeVideoDefaults.model);
    const videoDefaultDurationOptions = getVideoDurationOptions(activeVideoDefaults.model);
    const imageDefaultOptionState = resolveImageGeneratorModelOptions({
        providerId: imageProviderId,
        model: activeImageDefaults.model as ImageModel,
        imageSize: activeImageDefaults.imageSize,
        aspectRatio: activeImageDefaults.aspectRatio,
        quality: activeImageDefaults.quality,
        generateCount: activeImageDefaults.generateCount,
        referenceImageCount: 0,
    });
    const isOpenAiGptImageDefaultModel = imageDefaultOptionState.isOpenAiGptImageModel;
    const imageDefaultAspectRatioOptions = imageDefaultOptionState.availableAspectRatios;
    const imageDefaultSizeOptions = imageDefaultOptionState.availableImageSizes;
    const imageDefaultQualityOptions = imageDefaultOptionState.availableImageQualities;
    const derivedOpenAiGptImageDefaultAspectRatio = imageDefaultOptionState.displayedAspectRatio;

    const updateFeatureApiSettings = (featureId: AiFeatureId, updater: (current: ApiFeatureSettings) => ApiFeatureSettings) => {
        setFeatureApiSettings((prev) => ({
            ...prev,
            [featureId]: updater(prev[featureId]),
        }));
    };

    const handleFeatureProviderChange = (featureId: AiFeatureId, value: string) => {
        const nextProviderId = normalizeAiProviderId(value);
        updateFeatureApiSettings(featureId, () => ({
            providerId: nextProviderId,
            baseUrl: '',
            apiKey: '',
        }));
    };

    const updateActiveImageDefaults = (updater: (current: ImageGenerationDefaults) => ImageGenerationDefaults) => {
        setSettings((prev) => {
            const currentImageDefaults = getImageDefaultsForProvider(prev, imageProviderId);
            return setImageDefaultsForProvider(prev, imageProviderId, updater(currentImageDefaults));
        });
    };

    const updateActiveVideoDefaults = (updater: (current: VideoGenerationDefaults) => VideoGenerationDefaults) => {
        setSettings((prev) => {
            const currentVideoDefaults = getVideoDefaultsForProvider(prev, videoProviderId);
            return setVideoDefaultsForProvider(prev, videoProviderId, updater(currentVideoDefaults));
        });
    };

    const updateActiveVideoDefaultModel = (model: WorkbenchSettings['videoDefaults']['model']) => {
        updateActiveVideoDefaults((current) => {
            const aspectRatioOptions = getVideoAspectRatioOptions(model);
            const durationOptions = getVideoDurationOptions(model);
            return {
                ...current,
                model,
                aspectRatio: aspectRatioOptions.includes(current.aspectRatio) ? current.aspectRatio : aspectRatioOptions[0],
                duration: durationOptions.includes(current.duration) ? current.duration : durationOptions[0],
            };
        });
    };

    const handleBaseUrlPreset = (featureId: AiFeatureId, value: string) => {
        updateFeatureApiSettings(featureId, (current) => ({
            ...current,
            baseUrl: value,
        }));
    };

    const handleSave = () => {
        saveApiSettings({
            featureSettings: {
                chat: {
                    providerId: featureApiSettings.chat.providerId,
                    baseUrl: featureApiSettings.chat.baseUrl.trim(),
                    apiKey: featureApiSettings.chat.apiKey.trim(),
                },
                image: {
                    providerId: featureApiSettings.image.providerId,
                    baseUrl: featureApiSettings.image.baseUrl.trim(),
                    apiKey: featureApiSettings.image.apiKey.trim(),
                },
                video: {
                    providerId: featureApiSettings.video.providerId,
                    baseUrl: featureApiSettings.video.baseUrl.trim(),
                    apiKey: featureApiSettings.video.apiKey.trim(),
                },
            },
        });
        saveWorkbenchSettings(settings);
        showSavedState();
        if (mode === 'dialog') onClose?.();
    };

    const handleReset = async () => {
        clearApiSettings();
        setFeatureApiSettings(getApiSettings().featureSettings);
        setRevealedKeyFeature(null);
        setSettings(DEFAULT_WORKBENCH_SETTINGS);
        saveWorkbenchSettings(DEFAULT_WORKBENCH_SETTINGS);

        try {
            const nextSettings = await resetCdnCacheDirectory();
            applyCdnCacheSettings(nextSettings);
            setCdnCacheMessage('已恢复默认缓存目录');
            setCdnCacheError('');
        } catch (error: unknown) {
            setCdnCacheError(getErrorMessage(error));
            setCdnCacheMessage('');
        }

        try {
            const nextSettings = await resetUpscaleServiceBaseUrl();
            applyUpscaleServiceSettings(nextSettings);
            setUpscaleServiceMessage('已恢复默认 Upscayl 服务地址');
            setUpscaleServiceError('');
        } catch (error: unknown) {
            setUpscaleServiceError(getErrorMessage(error));
            setUpscaleServiceMessage('');
        }

        showSavedState();
    };

    const handleToggleAutoSave = async () => {
        let nextAutoSave = !settings.autoSaveGenerated;
        if (nextAutoSave && hasDirectoryPickerSupport()) {
            try {
                const handle = await requestAutoSaveDirectoryHandle();
                setHasAutoSaveDirectory(!!handle);
            } catch {
                nextAutoSave = true;
            }
        }
        setSettings((prev) => ({ ...prev, autoSaveGenerated: nextAutoSave }));
    };

    const handleChooseDirectory = async () => {
        try {
            const handle = await requestAutoSaveDirectoryHandle();
            setHasAutoSaveDirectory(!!handle);
        } catch {
            setHasAutoSaveDirectory(false);
        }
    };

    const handleRequestPersistentStorage = async () => {
        await requestPersistentStorage();
        setStorageEstimate(await getStorageEstimateInfo());
    };

    const handleSaveCdnCacheDirectory = async () => {
        setCdnCacheSaving(true);
        setCdnCacheError('');
        setCdnCacheMessage('');

        try {
            const nextSettings = cdnCacheDirectoryInput.trim()
                ? await saveCdnCacheDirectory(cdnCacheDirectoryInput)
                : await resetCdnCacheDirectory();

            applyCdnCacheSettings(nextSettings);
            setCdnCacheMessage(nextSettings.isCustomDirectory ? '缓存目录已更新' : '已恢复默认缓存目录');
        } catch (error: unknown) {
            setCdnCacheError(getErrorMessage(error));
        } finally {
            setCdnCacheSaving(false);
        }
    };

    const handleResetCdnCacheDirectory = async () => {
        setCdnCacheSaving(true);
        setCdnCacheError('');
        setCdnCacheMessage('');

        try {
            const nextSettings = await resetCdnCacheDirectory();
            applyCdnCacheSettings(nextSettings);
            setCdnCacheMessage('已恢复默认缓存目录');
        } catch (error: unknown) {
            setCdnCacheError(getErrorMessage(error));
        } finally {
            setCdnCacheSaving(false);
        }
    };

    const handleClearCdnCacheDirectory = async () => {
        if (!cdnCacheSettings) return;

        const confirmed = window.confirm(
            `确认清除以下目录中的 OpenLovart 缓存文件？\n\n${cdnCacheSettings.effectiveDirectory}`,
        );

        if (!confirmed) {
            return;
        }

        setCdnCacheClearing(true);
        setCdnCacheError('');
        setCdnCacheMessage('');

        try {
            const result = await clearCdnCacheDirectory();
            applyCdnCacheSettings(result);
            setCdnCacheMessage(`已清空 ${result.clearedFiles} 个缓存文件，释放 ${formatBytes(result.clearedBytes)}`);
        } catch (error: unknown) {
            setCdnCacheError(getErrorMessage(error));
        } finally {
            setCdnCacheClearing(false);
        }
    };

    const refreshUpscaleServiceStatus = async (showBusy = true) => {
        if (showBusy) {
            setUpscaleServiceRefreshing(true);
        }

        try {
            const nextSettings = await getUpscaleServiceSettings();
            applyUpscaleServiceSettings(nextSettings);
            setUpscaleServiceError('');
            return nextSettings;
        } catch (error: unknown) {
            setUpscaleServiceError(getErrorMessage(error));
            return null;
        } finally {
            if (showBusy) {
                setUpscaleServiceRefreshing(false);
            }
        }
    };

    const handleSaveUpscaleServiceBaseUrl = async () => {
        setUpscaleServiceSaving(true);
        setUpscaleServiceError('');
        setUpscaleServiceMessage('');

        try {
            const nextSettings = upscaleServiceBaseUrlInput.trim()
                ? await saveUpscaleServiceBaseUrl(upscaleServiceBaseUrlInput)
                : await resetUpscaleServiceBaseUrl();

            applyUpscaleServiceSettings(nextSettings);
            setUpscaleServiceMessage(nextSettings.isCustomBaseUrl ? 'Upscayl 服务地址已更新' : '已恢复默认 Upscayl 服务地址');
        } catch (error: unknown) {
            setUpscaleServiceError(getErrorMessage(error));
        } finally {
            setUpscaleServiceSaving(false);
        }
    };

    const handleResetUpscaleServiceBaseUrl = async () => {
        setUpscaleServiceSaving(true);
        setUpscaleServiceError('');
        setUpscaleServiceMessage('');

        try {
            const nextSettings = await resetUpscaleServiceBaseUrl();
            applyUpscaleServiceSettings(nextSettings);
            setUpscaleServiceMessage('已恢复默认 Upscayl 服务地址');
        } catch (error: unknown) {
            setUpscaleServiceError(getErrorMessage(error));
        } finally {
            setUpscaleServiceSaving(false);
        }
    };

    const activeTabLabel = settingsTabs.find(({ key }) => key === activeTab)?.label ?? '设置中心';
    const accountName = user ? user.firstName || user.username || '当前用户' : '未登录';
    const storageUsagePercent = storageEstimate
        ? Math.min(Math.max(storageEstimate.usageRatio * 100, 0), 100)
        : 0;

    return (
        <div data-testid={`settings-center-${mode}`} data-mode={mode} className="canvas-settings-shell">
            <style>{`.api-settings-storage-usage { width: ${storageUsagePercent}%; }`}</style>
            <div className="canvas-settings-layout">
                <nav className="canvas-settings-nav" aria-label="设置分类">
                    {settingsGroups.map(({ label, tabs }) => (
                        <div key={label} className="canvas-settings-nav-group" role="group" aria-label={label}>
                            {tabs.map(({ key, label: tabLabel, icon: Icon }) => (
                                <button
                                    key={key}
                                    type="button"
                                    data-testid={'settings-tab-' + key}
                                    aria-current={activeTab === key ? 'page' : undefined}
                                    onClick={() => setActiveTab(key)}
                                    className="canvas-settings-nav-button"
                                >
                                    <Icon size={15} aria-hidden="true" />
                                    <span>{tabLabel}</span>
                                </button>
                            ))}
                        </div>
                    ))}
                </nav>
                <div className="canvas-settings-main">
                    <header className="canvas-settings-header">
                        <h2 className="min-w-0 text-lg font-semibold">{activeTabLabel}</h2>
                        {mode === 'dialog' && onClose && (
                            <button type="button" title="关闭设置中心" aria-label="关闭设置中心" onClick={onClose} className="canvas-settings-action canvas-settings-icon shrink-0">
                                <X size={17} aria-hidden="true" />
                            </button>
                        )}
                    </header>
                    <label className="canvas-settings-category">
                        <span className="sr-only">设置分类</span>
                        <select className={settingsFieldClassName} value={activeTab} onChange={(event) => setActiveTab(event.target.value as SettingsTab)}>
                            {settingsGroups.map(({ label, tabs }) => (
                                <optgroup key={label} label={label}>
                                    {tabs.map(({ key, label: tabLabel }) => <option key={key} value={key}>{tabLabel}</option>)}
                                </optgroup>
                            ))}
                            <option value={accountTab.key}>{accountTab.label}</option>
                        </select>
                    </label>
                    <div
                        key={activeTab}
                        data-tab={activeTab}
                        className="canvas-settings-content"
                        role="region"
                        aria-label={activeTabLabel}
                        tabIndex={activeTab === 'shortcuts' ? 0 : undefined}
                    >
                        {activeTab === 'commands' && (
                            <>
                                {mode === 'page' && (
                                    <div className="canvas-settings-row mb-3">
                                        <p className="canvas-settings-note">打开画布项目后可执行命令。</p>
                                        <Link href="/projects" className="canvas-settings-action">打开项目</Link>
                                    </div>
                                )}
                                <CanvasCommandContent actions={commandActions} />
                            </>
                        )}

                        {activeTab === 'shortcuts' && <CanvasShortcutList />}

                        {activeTab === 'workspace' && (
                            <>
                                <SettingsSection title="显示偏好">
                                    <div className="canvas-settings-field-grid">
                                        <LabeledField label="界面主题">
                                            <select title="画布界面主题" data-testid="settings-canvas-theme" className={settingsFieldClassName} value={settings.canvasTheme} onChange={(event) => setSettings((prev) => ({ ...prev, canvasTheme: event.target.value as WorkbenchSettings['canvasTheme'] }))}>
                                                <option value="light">浅色</option>
                                                <option value="dark">深色</option>
                                            </select>
                                        </LabeledField>

                                        <LabeledField label="默认图片适配方式">
                                            <select title="默认图片适配方式" data-testid="settings-default-image-fit" className={settingsFieldClassName} value={settings.defaultImageFit} onChange={(event) => setSettings((prev) => ({ ...prev, defaultImageFit: event.target.value as WorkbenchSettings['defaultImageFit'] }))}>
                                                <option value="contain">完整显示</option>
                                                <option value="cover">铺满裁切</option>
                                            </select>
                                        </LabeledField>

                                        <LabeledField label="默认图片背景">
                                            <select title="默认图片背景" data-testid="settings-default-image-surface" className={settingsFieldClassName} value={settings.defaultImageSurface} onChange={(event) => setSettings((prev) => ({ ...prev, defaultImageSurface: event.target.value as WorkbenchSettings['defaultImageSurface'] }))}>
                                                <option value="checker">棋盘底</option>
                                                <option value="light">浅色底</option>
                                                <option value="dark">深色底</option>
                                            </select>
                                        </LabeledField>
                                    </div>
                                </SettingsSection>

                                <SettingsSection title="自动保存">
                                    <div className="canvas-settings-row">
                                        <div>
                                            <div className="text-[13px] font-medium">生成结果自动落盘</div>
                                            <p className="canvas-settings-note mt-0.5">未授权目录时改用浏览器下载。</p>
                                        </div>
                                        <button
                                            data-testid="settings-toggle-auto-save"
                                            type="button"
                                            role="switch"
                                            aria-label="生成结果自动落盘"
                                            aria-checked={settings.autoSaveGenerated}
                                            onClick={() => void handleToggleAutoSave()}
                                            className="canvas-settings-switch"
                                        />
                                    </div>
                                    <div className="canvas-settings-row border-t border-[var(--divider)] pt-2.5">
                                        <div>
                                            <div className="text-[13px]">自动保存目录</div>
                                            <p className="canvas-settings-note mt-0.5">{hasAutoSaveDirectory ? '已授权' : '尚未选择'}</p>
                                        </div>
                                        <button type="button" onClick={() => void handleChooseDirectory()} className="canvas-settings-action">
                                            {hasAutoSaveDirectory ? '更换目录' : '选择目录'}
                                        </button>
                                    </div>
                                </SettingsSection>
                            </>
                        )}

                        {activeTab === 'storage' && (
                            <>
                                <SettingsSection title="浏览器本地存储">
                                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                                        <span className="text-[13px] font-medium">当前占用</span>
                                        <span className="canvas-settings-note tabular-nums">
                                            {storageEstimate
                                                ? `${formatBytes(storageEstimate.usageBytes)} / ${formatBytes(storageEstimate.quotaBytes)} · ${Math.round(storageEstimate.usageRatio * 100)}%`
                                                : '暂无法获取'}
                                        </span>
                                    </div>
                                    {storageEstimate && (
                                        <div role="progressbar" aria-label="浏览器存储使用率" aria-valuenow={Math.round(storageUsagePercent)} className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--canvas-hover)]">
                                            <div
                                                className={`api-settings-storage-usage h-full rounded-full ${storageEstimate.usageRatio > 0.8 ? 'bg-amber-500' : storageEstimate.usageRatio > 0.6 ? 'bg-yellow-400' : 'bg-[var(--canvas-text-primary)]'}`}
                                            />
                                        </div>
                                    )}
                                    <div className="canvas-settings-row">
                                        <span className="text-[13px]">持久化{storageEstimate?.persisted ? '已开启' : '未开启'}</span>
                                        <button data-testid="settings-request-persistent-storage" type="button" onClick={() => void handleRequestPersistentStorage()} disabled={storageEstimate?.persisted} className="canvas-settings-action">
                                            {storageEstimate?.persisted ? '✓ 已开启' : '请求持久化'}
                                        </button>
                                    </div>
                                    <div className="canvas-settings-row">
                                        <span className="text-[13px]">本地存储预警</span>
                                        <button
                                            data-testid="settings-toggle-storage-warning"
                                            type="button"
                                            role="switch"
                                            aria-label="本地存储预警"
                                            aria-checked={settings.warnOnHighStorage}
                                            onClick={() => setSettings((prev) => ({ ...prev, warnOnHighStorage: !prev.warnOnHighStorage }))}
                                            className="canvas-settings-switch"
                                        />
                                    </div>
                                </SettingsSection>

                                <SettingsSection title="CDN 缓存">
                                    {cdnCacheLoading ? (
                                        <div data-testid="settings-cache-loading" role="status" className="canvas-settings-note">
                                            正在读取缓存状态…
                                        </div>
                                    ) : (
                                        <>
                                            <div className="canvas-settings-row">
                                                <div>
                                                    <div className="canvas-settings-note">当前生效目录</div>
                                                    <div data-testid="settings-cache-effective-directory" className="mt-0.5 break-all text-[13px] font-medium">
                                                        {cdnCacheSettings?.effectiveDirectory || '暂无法获取'}
                                                    </div>
                                                    {cdnCacheSettings && (
                                                        <div className="canvas-settings-note mt-1 flex flex-wrap gap-x-2 gap-y-0.5">
                                                            <span>{cdnCacheSettings.isCustomDirectory ? '自定义目录' : '默认目录'}</span>
                                                            <span className={cdnCacheSettings.writable ? 'text-[var(--canvas-success-text)]' : 'text-[var(--canvas-danger-text)]'}>
                                                                {cdnCacheSettings.writable ? '可写' : '不可写'}
                                                            </span>
                                                            <span className={cdnCacheSettings.exists ? undefined : 'text-[var(--canvas-danger-text)]'}>
                                                                {cdnCacheSettings.exists ? '目录已就绪' : '目录不存在'}
                                                            </span>
                                                        </div>
                                                    )}
                                                </div>
                                                <div className="text-right">
                                                    <div className="text-sm font-semibold tabular-nums">{formatBytes(cdnCacheSettings?.usageBytes ?? 0)}</div>
                                                    <div data-testid="settings-cache-file-count" className="canvas-settings-note">
                                                        {(cdnCacheSettings?.fileCount ?? 0)} 个缓存文件
                                                    </div>
                                                </div>
                                            </div>

                                            <details className="canvas-settings-disclosure">
                                                <summary className="cursor-pointer py-2 text-[13px] font-medium">目录与维护</summary>
                                                <div className="space-y-2.5 pb-1">
                                                    <LabeledField label="自定义缓存目录">
                                                        <input
                                                            data-testid="settings-cache-directory-input"
                                                            className={settingsFieldClassName}
                                                            type="text"
                                                            value={cdnCacheDirectoryInput}
                                                            onChange={(event) => setCdnCacheDirectoryInput(event.target.value)}
                                                            placeholder={cdnCacheSettings?.defaultDirectory || '例如 D:\\OpenLovartCache'}
                                                        />
                                                    </LabeledField>
                                                    <p className="canvas-settings-note break-all">默认目录 {cdnCacheSettings?.defaultDirectory || '暂无法获取'}</p>
                                                    <p className="canvas-settings-note">切换目录仅影响后续写入，已有缓存留在原目录。</p>
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <button
                                                            data-testid="settings-cache-save-button"
                                                            type="button"
                                                            onClick={() => void handleSaveCdnCacheDirectory()}
                                                            disabled={cdnCacheSaving || cdnCacheClearing}
                                                            className="canvas-settings-action canvas-settings-primary"
                                                        >
                                                            {cdnCacheSaving ? '保存中…' : '保存缓存目录'}
                                                        </button>
                                                        <button
                                                            data-testid="settings-cache-reset-button"
                                                            type="button"
                                                            onClick={() => void handleResetCdnCacheDirectory()}
                                                            disabled={cdnCacheSaving || cdnCacheClearing}
                                                            className="canvas-settings-action"
                                                        >
                                                            恢复默认目录
                                                        </button>
                                                        <button
                                                            data-testid="settings-cache-clear-button"
                                                            type="button"
                                                            onClick={() => void handleClearCdnCacheDirectory()}
                                                            disabled={cdnCacheSaving || cdnCacheClearing}
                                                            className="canvas-settings-action canvas-settings-danger"
                                                        >
                                                            {cdnCacheClearing ? '清理中…' : '清空当前缓存'}
                                                        </button>
                                                    </div>
                                                </div>
                                            </details>

                                            {cdnCacheMessage && (
                                                <div data-testid="settings-cache-message" role="status" className="text-xs text-[var(--canvas-success-text)]">
                                                    {cdnCacheMessage}
                                                </div>
                                            )}

                                            {cdnCacheError && (
                                                <div data-testid="settings-cache-error" role="alert" className="text-xs text-[var(--canvas-danger-text)]">
                                                    {cdnCacheError}
                                                </div>
                                            )}
                                        </>
                                    )}
                                </SettingsSection>
                            </>
                        )}

                        {activeTab === 'defaults' && (
                            <>
                                <SettingsSection title="图片生成">
                                    <div className="canvas-settings-field-grid">
                                        <LabeledField label="默认模型">
                                            <select title="图片默认模型" data-testid="settings-image-model" className={settingsFieldClassName} value={activeImageDefaults.model} onChange={(event) => updateActiveImageDefaults((current) => ({
                                                ...current,
                                                model: event.target.value as WorkbenchSettings['imageDefaults']['model'],
                                            }))}>
                                                {imageDefaultModelOptions.map((modelOption) => (
                                                    <option key={modelOption} value={modelOption}>{modelOption}</option>
                                                ))}
                                            </select>
                                        </LabeledField>
                                        {isGeekNowImage26Model(activeImageDefaults.model) && <>
                                            <LabeledField label="默认输出格式">
                                                <select title="图片默认输出格式" className={settingsFieldClassName} value={activeImageDefaults.outputFormat || 'png'}
                                                    onChange={event => updateActiveImageDefaults(current => ({ ...current, outputFormat: event.target.value === 'gif' ? 'gif' : 'png' }))}>
                                                    <option value="png">PNG 图片</option><option value="gif">GIF 动图</option>
                                                </select>
                                            </LabeledField>
                                            {activeImageDefaults.outputFormat === 'gif' && <>
                                                <LabeledField label="默认 GIF 帧数">
                                                    <input aria-label="默认 GIF 帧数" className={settingsFieldClassName} type="number" min={2} max={64} value={activeImageDefaults.frameCount ?? 9}
                                                        onChange={event => updateActiveImageDefaults(current => ({ ...current, frameCount: Number(event.target.value) }))} />
                                                </LabeledField>
                                                <LabeledField label="默认每帧毫秒">
                                                    <input aria-label="默认 GIF 每帧时长" className={settingsFieldClassName} type="number" min={20} max={2000} step={10} value={activeImageDefaults.frameDurationMs ?? 200}
                                                        onChange={event => updateActiveImageDefaults(current => ({ ...current, frameDurationMs: Number(event.target.value) }))} />
                                                </LabeledField>
                                            </>}
                                        </>}
                                        <LabeledField label="默认图片尺寸">
                                            <select title="图片默认尺寸" data-testid="settings-image-size" className={settingsFieldClassName} value={activeImageDefaults.imageSize} onChange={(event) => updateActiveImageDefaults((current) => ({
                                                ...current,
                                                imageSize: event.target.value,
                                                aspectRatio: isOpenAiGptImageDefaultModel
                                                    ? resolveOpenAiGptImageAspectRatio(event.target.value, current.aspectRatio)
                                                    : current.aspectRatio,
                                            }))}>
                                                {imageDefaultSizeOptions.map((value) => (
                                                    <option key={value} value={value}>{value}</option>
                                                ))}
                                            </select>
                                        </LabeledField>
                                        <LabeledField label={isOpenAiGptImageDefaultModel ? '派生宽高比' : '默认宽高比'}>
                                            {isOpenAiGptImageDefaultModel ? (
                                                <div className={`${settingsFieldClassName} flex flex-wrap items-center justify-between gap-x-2`}>
                                                    <span>{derivedOpenAiGptImageDefaultAspectRatio}</span>
                                                    <span className="canvas-settings-note">{activeImageDefaults.imageSize === 'auto' ? '模型决定' : '按尺寸推导'}</span>
                                                </div>
                                            ) : (
                                                <select title="图片默认宽高比" data-testid="settings-image-aspect-ratio" className={settingsFieldClassName} value={activeImageDefaults.aspectRatio} onChange={(event) => updateActiveImageDefaults((current) => ({
                                                    ...current,
                                                    aspectRatio: event.target.value as WorkbenchSettings['imageDefaults']['aspectRatio'],
                                                }))}>
                                                    {imageDefaultAspectRatioOptions.map((value) => (
                                                        <option key={value} value={value}>{value}</option>
                                                    ))}
                                                </select>
                                            )}
                                        </LabeledField>
                                        {!isLocalImageProvider(imageProviderId) && <LabeledField label="默认生成张数">
                                            <select title="图片默认生成张数" data-testid="settings-image-generate-count" className={settingsFieldClassName} value={activeImageDefaults.generateCount} onChange={(event) => updateActiveImageDefaults((current) => ({
                                                ...current,
                                                generateCount: Number(event.target.value) as WorkbenchSettings['imageDefaults']['generateCount'],
                                            }))}>
                                                {[1, 2, 3, 4].map((value) => (
                                                    <option key={value} value={value}>{value} 张</option>
                                                ))}
                                            </select>
                                        </LabeledField>}
                                        {isOpenAiGptImageDefaultModel && !isGeekNowImage26Model(activeImageDefaults.model) && (
                                            <LabeledField label="默认质量">
                                                <select title="图片默认质量" data-testid="settings-image-quality" className={settingsFieldClassName} value={activeImageDefaults.quality} onChange={(event) => updateActiveImageDefaults((current) => ({
                                                    ...current,
                                                    quality: isGeekNowImage26Model(current.model) ? resolveGeekNowImageQuality(event.target.value) : resolveOpenAiGptImageQuality(event.target.value),
                                                }))}>
                                                    {imageDefaultQualityOptions.map((value) => (
                                                        <option key={value} value={value}>{value}</option>
                                                    ))}
                                                </select>
                                            </LabeledField>
                                        )}
                                    </div>
                                    {isOpenAiGptImageDefaultModel && (
                                        <details className="canvas-settings-disclosure">
                                            <summary className="canvas-settings-note cursor-pointer py-1.5">GPT Image 尺寸说明</summary>
                                            <p className="canvas-settings-note">
                                                自定义尺寸的宽高需为 16 的倍数，最长边 ≤ 3840，长短边比 ≤ 3:1，总像素 655,360–8,294,400。
                                            </p>
                                        </details>
                                    )}
                                </SettingsSection>

                                <SettingsSection title="视频生成">
                                    <div className="canvas-settings-field-grid">
                                        <LabeledField label="默认模型">
                                            <select title="视频默认模型" data-testid="settings-video-model" className={settingsFieldClassName} value={activeVideoDefaults.model} onChange={(event) => updateActiveVideoDefaultModel(event.target.value as WorkbenchSettings['videoDefaults']['model'])}>
                                                {videoDefaultModelOptions.map((modelOption) => (
                                                    <option key={modelOption} value={modelOption}>{VIDEO_MODEL_LABELS[modelOption] || modelOption}</option>
                                                ))}
                                            </select>
                                        </LabeledField>
                                        <LabeledField label="默认宽高比">
                                            <select title="视频默认宽高比" data-testid="settings-video-aspect-ratio" className={settingsFieldClassName} value={activeVideoDefaults.aspectRatio} onChange={(event) => updateActiveVideoDefaults((current) => ({ ...current, aspectRatio: event.target.value as WorkbenchSettings['videoDefaults']['aspectRatio'] }))}>
                                                {videoDefaultAspectRatioOptions.map((value) => (
                                                    <option key={value} value={value}>{value}</option>
                                                ))}
                                            </select>
                                        </LabeledField>
                                        <LabeledField label="默认时长">
                                            <select title="视频默认时长" data-testid="settings-video-duration" className={settingsFieldClassName} value={activeVideoDefaults.duration} onChange={(event) => updateActiveVideoDefaults((current) => ({ ...current, duration: event.target.value as WorkbenchSettings['videoDefaults']['duration'] }))}>
                                                {videoDefaultDurationOptions.map((value) => (
                                                    <option key={value} value={value}>{value}</option>
                                                ))}
                                            </select>
                                        </LabeledField>
                                    </div>
                                    <div className="canvas-settings-row">
                                        <span className="text-[13px]">默认增强提示词</span>
                                        <button
                                            data-testid="settings-video-enhance-prompt"
                                            type="button"
                                            role="switch"
                                            aria-label="默认增强提示词"
                                            aria-checked={activeVideoDefaults.enhancePrompt}
                                            onClick={() => updateActiveVideoDefaults((current) => ({ ...current, enhancePrompt: !current.enhancePrompt }))}
                                            className="canvas-settings-switch"
                                        />
                                    </div>
                                </SettingsSection>
                            </>
                        )}

                        {activeFeatureId && activeFeatureSettings && activeFeatureProvider && (
                            <div className="space-y-3">
                                <LabeledField label="API 平台">
                                    <select
                                        data-testid={`settings-${activeFeatureId}-provider`}
                                        className={settingsFieldClassName}
                                        value={activeFeatureSettings.providerId}
                                        onChange={(event) => handleFeatureProviderChange(activeFeatureId, event.target.value)}
                                    >
                                        {AI_PROVIDER_OPTIONS.filter((provider) => provider.capabilities[activeFeatureId]).map((provider) => (
                                            <option key={provider.id} value={provider.id}>{provider.label}</option>
                                        ))}
                                    </select>
                                </LabeledField>

                                {!isLocalImageProvider(activeFeatureProvider.id) && <>
                                    <LabeledField label="API Base URL">
                                        <input
                                            data-testid={`settings-${activeFeatureId}-base-url`}
                                            className={settingsFieldClassName}
                                            type="url"
                                            value={activeFeatureSettings.baseUrl}
                                            onChange={(event) => updateFeatureApiSettings(activeFeatureId, (current) => ({
                                                ...current,
                                                baseUrl: event.target.value,
                                            }))}
                                            placeholder={activeFeatureProvider.defaultBaseUrl}
                                        />
                                    </LabeledField>

                                    {activeFeatureProvider.baseUrlOptions && activeFeatureProvider.baseUrlOptions.length > 0 && (
                                        <div className="flex flex-wrap gap-1.5" role="group" aria-label="预设地址">
                                            {activeFeatureProvider.baseUrlOptions.map((option) => (
                                                <button
                                                    key={option.value}
                                                    type="button"
                                                    aria-pressed={activeFeatureSettings.baseUrl === option.value}
                                                    onClick={() => handleBaseUrlPreset(activeFeatureId, option.value)}
                                                    className="canvas-settings-action"
                                                >
                                                    {option.label}
                                                </button>
                                            ))}
                                        </div>
                                    )}

                                    <div className="relative">
                                        <LabeledField label="API Key" hint="仅保存在此浏览器">
                                            <input
                                                data-testid={`settings-${activeFeatureId}-api-key`}
                                                className={`${settingsFieldClassName} pr-10 font-mono`}
                                                type={revealedKeyFeature === activeFeatureId ? 'text' : 'password'}
                                                value={activeFeatureSettings.apiKey}
                                                onChange={(event) => updateFeatureApiSettings(activeFeatureId, (current) => ({
                                                    ...current,
                                                    apiKey: event.target.value,
                                                }))}
                                                placeholder="sk-xxxxxxxxxxxxxxxx"
                                            />
                                        </LabeledField>
                                        <button
                                            title={revealedKeyFeature === activeFeatureId ? '隐藏 API Key' : '显示 API Key'}
                                            data-testid={`settings-${activeFeatureId}-api-key-toggle`}
                                            type="button"
                                            onClick={() => setRevealedKeyFeature((prev) => prev === activeFeatureId ? null : activeFeatureId)}
                                            className="canvas-settings-reveal"
                                        >
                                            {revealedKeyFeature === activeFeatureId ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                                        </button>
                                    </div>
                                </>}
                            </div>
                        )}

                        {activeTab === 'api' && (
                            <SettingsSection title="Upscayl 服务">
                                {upscaleServiceLoading ? (
                                    <div data-testid="settings-upscale-loading" role="status" className="canvas-settings-note">
                                        正在读取服务状态…
                                    </div>
                                ) : (
                                    <>
                                        <div>
                                            <div className="canvas-settings-note">当前生效地址</div>
                                            <div data-testid="settings-upscale-effective-base-url" className="mt-0.5 break-all text-[13px] font-medium">
                                                {upscaleServiceSettings?.effectiveBaseUrl || '暂无法获取'}
                                            </div>
                                            {upscaleServiceSettings && (
                                                <div className="canvas-settings-note mt-1 flex flex-wrap gap-x-2 gap-y-0.5">
                                                    <span>{upscaleServiceSettings.isCustomBaseUrl ? '自定义地址' : '默认地址'}</span>
                                                    <span className={upscaleServiceSettings.health.ok ? 'text-[var(--canvas-success-text)]' : 'text-[var(--canvas-danger-text)]'}>
                                                        {upscaleServiceSettings.health.ok ? '服务可用' : '服务不可用'}
                                                    </span>
                                                    {upscaleServiceSettings.health.gpu && <span>GPU {upscaleServiceSettings.health.gpu}</span>}
                                                </div>
                                            )}
                                            </div>

                                            <LabeledField label="Upscayl 服务地址">
                                                <input
                                                    data-testid="settings-upscale-base-url-input"
                                                    className={settingsFieldClassName}
                                                    type="url"
                                                    value={upscaleServiceBaseUrlInput}
                                                    onChange={(event) => setUpscaleServiceBaseUrlInput(event.target.value)}
                                                    placeholder={upscaleServiceSettings?.defaultBaseUrl || '例如 http://127.0.0.1:3001'}
                                                />
                                            </LabeledField>

                                            <p className="canvas-settings-note break-all">服务端默认地址 {upscaleServiceSettings?.defaultBaseUrl || '暂无法获取'}</p>
                                            {upscaleServiceSettings?.health.details && (
                                                <p className="text-xs text-[var(--canvas-danger-text)]">{upscaleServiceSettings.health.details}</p>
                                            )}

                                            <div className="flex flex-wrap items-center gap-2">
                                                <button
                                                    data-testid="settings-upscale-save-button"
                                                    type="button"
                                                    onClick={() => void handleSaveUpscaleServiceBaseUrl()}
                                                    disabled={upscaleServiceSaving || upscaleServiceRefreshing}
                                                    className="canvas-settings-action canvas-settings-primary"
                                                >
                                                    {upscaleServiceSaving ? '保存中…' : '保存服务地址'}
                                                </button>
                                                <button
                                                    data-testid="settings-upscale-reset-button"
                                                    type="button"
                                                    onClick={() => void handleResetUpscaleServiceBaseUrl()}
                                                    disabled={upscaleServiceSaving || upscaleServiceRefreshing}
                                                    className="canvas-settings-action"
                                                >
                                                    恢复默认地址
                                                </button>
                                                <button
                                                    data-testid="settings-upscale-refresh-button"
                                                    type="button"
                                                    onClick={() => void refreshUpscaleServiceStatus()}
                                                    disabled={upscaleServiceSaving || upscaleServiceRefreshing}
                                                    className="canvas-settings-action"
                                                >
                                                    {upscaleServiceRefreshing ? '检测中…' : '检测连接'}
                                                </button>
                                            </div>

                                            {upscaleServiceMessage && (
                                                <div data-testid="settings-upscale-message" role="status" className="text-xs text-[var(--canvas-success-text)]">
                                                    {upscaleServiceMessage}
                                                </div>
                                            )}

                                            {upscaleServiceError && (
                                                <div data-testid="settings-upscale-error" role="alert" className="text-xs text-[var(--canvas-danger-text)]">
                                                    {upscaleServiceError}
                                                </div>
                                            )}
                                        </>
                                    )}
                                </SettingsSection>
                        )}

                        {activeTab === 'account' && (
                            <>
                                <SettingsSection title="登录状态">
                                    {user ? (
                                        <div className="canvas-settings-row">
                                            <div>
                                                <div className="text-[13px] font-medium">{accountName}</div>
                                                <div className="canvas-settings-note mt-0.5 break-all">{user.primaryEmailAddress?.emailAddress || '暂无邮箱信息'}</div>
                                            </div>
                                            <span className="canvas-settings-note">已登录</span>
                                        </div>
                                    ) : (
                                        <p className="canvas-settings-note">未登录，设置在本地生效。</p>
                                    )}
                                </SettingsSection>
                                <SettingsSection title="生效范围">
                                    <dl className="space-y-2 text-[13px]">
                                        <div className="canvas-settings-row">
                                            <dt>模型与工作台设置</dt>
                                            <dd className="canvas-settings-note">当前浏览器</dd>
                                        </div>
                                        <div className="canvas-settings-row">
                                            <dt>CDN 缓存与 Upscayl</dt>
                                            <dd className="canvas-settings-note">当前运行实例</dd>
                                        </div>
                                    </dl>
                                </SettingsSection>
                                <SettingsSection title="重置设置">
                                    <div className="canvas-settings-row">
                                        <div>
                                            <div className="text-[13px] font-medium">恢复全部默认设置</div>
                                            <p className="canvas-settings-note mt-0.5">工作台、模型接入、缓存目录和 Upscayl 地址。</p>
                                        </div>
                                        <button data-testid="settings-reset-button" type="button" onClick={handleReset} className="canvas-settings-action canvas-settings-danger">
                                            恢复默认
                                        </button>
                                    </div>
                                </SettingsSection>
                            </>
                        )}
                    </div>
                </div>
                <div className="canvas-settings-account">
                    <button
                        type="button"
                        data-testid="settings-tab-account"
                        aria-current={activeTab === accountTab.key ? 'page' : undefined}
                        onClick={() => setActiveTab(accountTab.key)}
                        className="canvas-settings-nav-button"
                    >
                        <UserIcon size={15} aria-hidden="true" />
                        <span className="min-w-0">
                            <span className="block font-medium">{accountTab.label}</span>
                            <span className="canvas-settings-note block truncate" title={accountName}>{accountName}</span>
                        </span>
                    </button>
                </div>
                <footer className="canvas-settings-actions">
                    <button
                        data-testid="settings-save-button"
                        type="button"
                        onClick={handleSave}
                        className="canvas-settings-action canvas-settings-primary"
                        data-saved={saved}
                    >
                        {saved && <Check size={14} aria-hidden="true" />}
                        {saved ? '已保存' : mode === 'dialog' ? '保存并关闭' : '保存设置'}
                    </button>
                </footer>
            </div>
        </div>
    );
}

interface ApiSettingsDialogProps {
    commandActions: CanvasCommandAction[];
    onClose: () => void;
}

export function ApiSettingsDialog({ commandActions, onClose }: ApiSettingsDialogProps) {
    const dialogRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const previousFocus = document.activeElement;
        dialogRef.current?.focus({ preventScroll: true });
        return () => {
            if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
                previousFocus.focus({ preventScroll: true });
            }
        };
    }, []);

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (dialogRef.current && !dialogRef.current.contains(event.target as Node)) {
                onClose();
            }
        };

        const handleEsc = (event: KeyboardEvent) => {
            if (event.key === 'Escape' && !event.isComposing) onClose();
        };

        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('keydown', handleEsc);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('keydown', handleEsc);
        };
    }, [onClose]);

    return createPortal(
        <div className="fixed inset-0 z-[300] flex items-center justify-center bg-black/30 px-4 py-6 backdrop-blur-sm animate-in fade-in duration-200">
            <div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-label="设置中心"
                tabIndex={-1}
                className="canvas-settings-dialog w-full min-w-0 outline-none"
                onKeyDown={(event) => {
                    if (event.key !== 'Escape') event.stopPropagation();
                }}
                onPaste={(event) => event.stopPropagation()}
            >
                <SettingsCenterContent commandActions={commandActions} onClose={onClose} />
            </div>
        </div>,
        document.body,
    );
}

