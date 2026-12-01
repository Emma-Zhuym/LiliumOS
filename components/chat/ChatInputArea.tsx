import React, { useRef, useState, useEffect, useCallback, useMemo } from 'react';
import { ShareNetwork, Trash, Plus, Smiley, PaperPlaneTilt, Lightning, X, Money, BookOpenText, GearSix, Image, Lock, ArrowsClockwise, ChatCircleDots, CalendarBlank, ForkKnife, Coffee, Code, Brain, PencilSimple, NotePencil, GameController, Microphone, Waveform, Sparkle, CaretDown, FadersHorizontal, LinkSimple, MagicWand, Alarm, Star, Stop } from '@phosphor-icons/react'; // [EM: icons NotePencil/GameController/Microphone/Waveform]
import { intifaceClient } from '../../utils/intifaceClient'; // [EM: intiface]
import PrivateMomentButton from './PrivateMomentButton'; // [EM: char-drives-private]
import OocButton from './OocButton'; // [EM: ooc]
import { CharacterProfile, ChatTheme, EmojiCategory, Emoji, ApiPreset } from '../../types';
import { PRESET_THEMES } from './ChatConstants';
import TokenImg from '../os/TokenImg';
import { AcnhActionTile } from '../os/acnhIcons';
import { isIOSStandaloneWebApp } from '../../utils/iosStandalone';
import { trackEvent } from '../../utils/analytics';
import { F, S, R, HUE } from '../../utils/clayTokens'; // [EM: input-preferences-clay]
import { findEmojiSuggestions } from '../../utils/emojiSuggestions';
import { groupApiPresets } from '../../utils/apiPresetGroups'; // [EM: api-preset-group]

const EMOJI_PAGE_SIZE = 40;

interface ChatInputAreaProps {
    input: string;
    setInput: (v: string) => void;
    isTyping: boolean;
    selectionMode: boolean;
    showPanel: 'none' | 'actions' | 'emojis' | 'chars';
    setShowPanel: (v: 'none' | 'actions' | 'emojis' | 'chars') => void;
    onSend: () => void;
    /** 私聊可把底部发送按钮切换为手动生成入口；其他复用方保持原行为。 */
    sendButtonGenerates?: boolean;
    enterToSend?: boolean;
    onGenerate?: () => void;
    autoReplyEnabled?: boolean;
    autoReplySeconds?: number | null;
    onCancelAutoReply?: () => void;
    onInputFocusChange?: (focused: boolean) => void;
    onAuxiliaryPanelChange?: (open: boolean) => void; // [EM: chat-quick-toolbar-auto-reply]
    onDeleteSelected: () => void;
    onForwardSelected?: () => void;
    onFavoriteSelected?: () => void; // [EM: multi-select-favorite]
    onRewriteSelected?: () => void; // [EM: rewrite-bubbles] 选的都是最近一轮 TA 说的话才给
    onStopReply?: () => void; // [EM: reply-stop]
    canStopReply?: boolean; // [EM: reply-stop] 本机在生成，或还欠着一条云端回复
    favoriteSelectedCount?: number; // [EM: multi-select-favorite]
    selectedCount: number;
    emojis: Emoji[];
    emojiSuggestionsEnabled?: boolean;
    /** Visible library across all categories, independent of the open emoji tab. */
    suggestionEmojis?: Emoji[];
    /** 以下会话切换/主题 props 仅私聊使用；群聊等复用方不传（'chars' 面板不会被打开） */
    characters?: CharacterProfile[];
    activeCharacterId?: string;
    onCharSelect?: (id: string) => void;
    /** 每个角色的未读消息数，用于在「切换会话」头像上显示红点 */
    unreadMessages?: Record<string, number>;
    customThemes?: ChatTheme[];
    onUpdateTheme?: (id: string) => void;
    onRemoveTheme?: (id: string) => void;
    activeThemeId?: string;
    /** 提供时整体替换内置 actions 双页网格——群聊传自己的功能格。不传 = 原行为 */
    actionsContent?: React.ReactNode;
    onPanelAction: (type: string, payload?: any) => void;
    onImageSelect: (file: File) => void | Promise<void>; // [EM: chat-multi-image] 返回 Promise 时一张发完再发下一张
    isSummarizing: boolean;
    // Categories Support
    categories?: EmojiCategory[];
    activeCategory?: string;
    // Reroll Support
    onReroll: () => void;
    canReroll: boolean;
    // Proactive messaging
    isProactiveActive?: boolean;
    // HTML 模块模式
    htmlModeEnabled?: boolean;
    // 思考过程展示（会话级）
    showThinkingChain?: boolean;
    // Input style
    inputStyle?: 'default' | 'rounded' | 'flat' | 'wechat' | 'ios' | 'telegram' | 'discord' | 'pixel';
    sendButtonStyle?: 'circle' | 'pill' | 'minimal';
    chromeStyle?: 'soft' | 'flat' | 'floating' | 'pixel';
    /** 外观设置中开启的聊天快捷栏：默认关闭，避免改动上游输入栏形态。 */
    // [EM-START: chat-quick-toolbar-props]
    quickToolbarEnabled?: boolean;
    apiPresets?: ApiPreset[];
    activeApiPresetId?: string;
    onApiPresetSelect?: (preset: ApiPreset) => void;
    onFollowMainApi?: () => void;
    // [EM-END: chat-quick-toolbar-props]
    /** 动森彩蛋模式：输入栏换成木质草绿圆角。 */
    acnh?: boolean;
    /** STT 语音发送回调：文字内容 + 录音时长 */
    // [EM-START: voice-props]
    onVoiceSend?: (text: string, durationMs: number) => void;
    // [EM-END: voice-props]
}

const ChatInputArea: React.FC<ChatInputAreaProps> = ({
    input, setInput, isTyping, selectionMode,
    showPanel, setShowPanel, onSend, onDeleteSelected, onForwardSelected, onFavoriteSelected, onRewriteSelected, favoriteSelectedCount = 0, onStopReply, canStopReply = false, selectedCount, // [EM: multi-select-favorite] [EM: reply-stop]
    sendButtonGenerates = true, enterToSend = true, onGenerate, // [EM: permanent-composer-generation]
    autoReplyEnabled = false, autoReplySeconds = null, onCancelAutoReply, onInputFocusChange, onAuxiliaryPanelChange,
    emojis, characters = [], activeCharacterId = '', onCharSelect = () => {},
    emojiSuggestionsEnabled = false, suggestionEmojis = emojis,
    unreadMessages = {},
    customThemes = [], onUpdateTheme = () => {}, onRemoveTheme = () => {}, activeThemeId = '',
    actionsContent,
    onPanelAction, onImageSelect, isSummarizing,
    categories = [], activeCategory = 'default',
    onReroll, canReroll,
    isProactiveActive,
    htmlModeEnabled = false,
    showThinkingChain = false,
    inputStyle = 'default',
    sendButtonStyle = 'circle',
    chromeStyle = 'soft',
    quickToolbarEnabled = false,
    apiPresets = [],
    activeApiPresetId,
    onApiPresetSelect,
    onFollowMainApi,
    acnh = false,
    onVoiceSend,
}) => {
    const chatImageInputRef = useRef<HTMLInputElement>(null);
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const sendButtonRef = useRef<HTMLButtonElement>(null);
    const suggestionsRef = useRef<HTMLDivElement>(null);
    const [isInputFocused, setIsInputFocused] = useState(false);
    const [isComposing, setIsComposing] = useState(false);
    const [dismissedSuggestionInput, setDismissedSuggestionInput] = useState<string | null>(null);
    const suggestedEmojis = useMemo(() => emojiSuggestionsEnabled && !isComposing && !selectionMode
        && showPanel === 'none' && dismissedSuggestionInput !== input
        ? findEmojiSuggestions(suggestionEmojis, input) : [],
    [emojiSuggestionsEnabled, isComposing, selectionMode, showPanel, dismissedSuggestionInput, suggestionEmojis, input]);

    useEffect(() => {
        setDismissedSuggestionInput(null);
    }, [input, activeCharacterId]);
    const canSwitchToGenerate = sendButtonGenerates && !!onGenerate;
    const canEndEditing = canSwitchToGenerate || autoReplyEnabled;
    const isGenerateButton = canSwitchToGenerate && !isInputFocused;
    // [EM-START: reply-stop] 回复进行中：生成钮（或空输入时的发送钮）变成停止
    const isStopButton = !!onStopReply && canStopReply && (isGenerateButton || !input.trim());
    const primaryButtonDisabled = isStopButton ? false : isGenerateButton ? isTyping : !input.trim();
    // [EM-END: reply-stop]

    useEffect(() => {
        onInputFocusChange?.(isInputFocused);
    }, [isInputFocused, onInputFocusChange]);

    useEffect(() => {
        setIsInputFocused(!!textareaRef.current && document.activeElement === textareaRef.current);
    }, [selectionMode, activeCharacterId]);

    useEffect(() => {
        if (!canEndEditing || !isInputFocused) return;
        // 移动浏览器点非可聚焦区域不一定失焦，明确让「点聊天空白处」结束编辑。
        const blurOnOutsidePointer = (event: PointerEvent) => {
            const target = event.target;
            if (!(target instanceof Node)) return;
            if (textareaRef.current?.contains(target) || sendButtonRef.current?.contains(target) || suggestionsRef.current?.contains(target)) return;
            textareaRef.current?.blur();
        };
        document.addEventListener('pointerdown', blurOnOutsidePointer, true);
        return () => document.removeEventListener('pointerdown', blurOnOutsidePointer, true);
    }, [canEndEditing, isInputFocused]);
    const [actionsPage, setActionsPage] = useState<0 | 1>(0);
    // 气泡样式面板：搜索 + 两步确认删除（防止 hover 小 × 误删）
    const [bubbleSearch, setBubbleSearch] = useState('');
    // 会话面板的主要用途仍是切换聊天；气泡选择作为次级工具默认收起。
    const [isBubbleSectionOpen, setIsBubbleSectionOpen] = useState(false);
    const [pendingDeleteThemeId, setPendingDeleteThemeId] = useState<string | null>(null);
    const [emojiSelectionMode, setEmojiSelectionMode] = useState(false);
    const [selectedEmojis, setSelectedEmojis] = useState<Emoji[]>([]);
    const [showApiPresets, setShowApiPresets] = useState(false);
    // [EM-START: chat-quick-toolbar-auto-reply]
    useEffect(() => { setShowApiPresets(false); }, [activeCharacterId]);
    useEffect(() => {
        onAuxiliaryPanelChange?.(quickToolbarEnabled && showApiPresets && !selectionMode);
        return () => onAuxiliaryPanelChange?.(false);
    }, [quickToolbarEnabled, showApiPresets, selectionMode, onAuxiliaryPanelChange]);
    // [EM-END: chat-quick-toolbar-auto-reply]
    // 分组太多时横向拖不动：提供「展开全部分组」网格总览
    const [showCategoryOverview, setShowCategoryOverview] = useState(false);
    // 手动分页避免旧版/第三方 WebView 不触发 IntersectionObserver，永远卡在「加载中」。
    const [emojiPage, setEmojiPage] = useState(0);
    const emojiPageCount = Math.max(1, Math.ceil(emojis.length / EMOJI_PAGE_SIZE));
    const emojiPageStart = emojiPage * EMOJI_PAGE_SIZE;
    const visibleEmojis = emojis.slice(emojiPageStart, emojiPageStart + EMOJI_PAGE_SIZE);
    useEffect(() => {
        setEmojiPage(0);
    }, [activeCategory]);
    useEffect(() => {
        setEmojiPage(current => Math.min(current, emojiPageCount - 1));
    }, [emojiPageCount]);
    const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const startPos = useRef({ x: 0, y: 0 });
    const isLongPressTriggered = useRef(false); // Track if long press action fired
    const actionsSwipeStart = useRef<{ x: number; y: number } | null>(null);
    const actionsSwipeMoved = useRef(false);
    const useIOSStandaloneInputFix = isIOSStandaloneWebApp();

    const handleKeyDown = (e: React.KeyboardEvent) => {
        // 候选词确认不能当发送；229 兼容部分输入法在确认时漏报 isComposing。
        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
        if (e.key === 'Escape' && canEndEditing) {
            textareaRef.current?.blur();
        }
        if (enterToSend && e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            onSend();
        }
    };

    // [EM-START: chat-multi-image] 一次选多张（最多 9 张），按选的顺序一张一张发：
    // 自动回复要等这几张都发完才开始倒数，所以只回一次
    const handleImageChange = async (e: React.ChangeEvent<HTMLInputElement>, type: 'chat' | 'bg') => {
        const files = Array.from(e.target.files ?? []).slice(0, 9);
        if (e.target) e.target.value = ''; // Reset
        for (const file of files) await onImageSelect(file);
    };
    // [EM-END: chat-multi-image]

    // --- Unified Touch/Long-Press Logic ---
    
    const clearTimer = () => {
        if (longPressTimer.current) {
            clearTimeout(longPressTimer.current);
            longPressTimer.current = null;
        }
    };

    const handleTouchStart = (item: any, type: 'emoji' | 'category', e: React.TouchEvent | React.MouseEvent) => {
        // 1. Always reset state first to ensure clean slate for any interaction
        // This fixes the bug where deleting a category leaves the flag true, blocking clicks on system categories
        clearTimer(); 
        isLongPressTriggered.current = false;

        // 2. Skip long-press for the default category (no options needed)
        if (type === 'category' && item.id === 'default') return;
        
        // 3. Store coordinates and start timer for valid long-press candidates
        if ('touches' in e) {
            startPos.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        } else {
            startPos.current = { x: e.clientX, y: e.clientY };
        }

        longPressTimer.current = setTimeout(() => {
            isLongPressTriggered.current = true;
            // Trigger action
            if (type === 'emoji') {
                // 不在批量选择态时, 长按单个表情弹出操作菜单 (修改名称 / 删除)。
                // 批量删除仍可通过右上角铅笔按钮进入多选态。
                if (!emojiSelectionMode) {
                    onPanelAction('emoji-options', item);
                }
            } else {
                onPanelAction('category-options', item);
            }
        }, 500); // 500ms threshold
    };

    const handleTouchMove = (e: React.TouchEvent | React.MouseEvent) => {
        if (!longPressTimer.current) return;

        let clientX, clientY;
        if ('touches' in e) {
            clientX = e.touches[0].clientX;
            clientY = e.touches[0].clientY;
        } else {
            clientX = e.clientX;
            clientY = e.clientY;
        }

        const diffX = Math.abs(clientX - startPos.current.x);
        const diffY = Math.abs(clientY - startPos.current.y);

        // Cancel long press if moved more than 10px (scrolling)
        if (diffX > 10 || diffY > 10) {
            clearTimer();
        }
    };

    const handleTouchEnd = () => {
        clearTimer();
    };

    // --- Actions Panel Swipe (left/right page switch) ---
    const handleActionsSwipeStart = (e: React.TouchEvent) => {
        const t = e.touches[0];
        actionsSwipeStart.current = { x: t.clientX, y: t.clientY };
        actionsSwipeMoved.current = false;
    };

    const handleActionsSwipeMove = (e: React.TouchEvent) => {
        if (!actionsSwipeStart.current) return;
        const t = e.touches[0];
        const dx = t.clientX - actionsSwipeStart.current.x;
        const dy = t.clientY - actionsSwipeStart.current.y;
        if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
            actionsSwipeMoved.current = true;
        }
    };

    const handleActionsSwipeEnd = (e: React.TouchEvent) => {
        if (!actionsSwipeStart.current) return;
        const t = e.changedTouches[0];
        const dx = t.clientX - actionsSwipeStart.current.x;
        const dy = t.clientY - actionsSwipeStart.current.y;
        actionsSwipeStart.current = null;
        const SWIPE_THRESHOLD = 40;
        if (Math.abs(dx) > SWIPE_THRESHOLD && Math.abs(dx) > Math.abs(dy)) {
            if (dx < 0 && actionsPage < 1) {
                setActionsPage((actionsPage + 1) as 0 | 1);
            } else if (dx > 0 && actionsPage > 0) {
                setActionsPage((actionsPage - 1) as 0 | 1);
            }
        }
    };

    const handleActionsClickCapture = (e: React.MouseEvent) => {
        if (actionsSwipeMoved.current) {
            e.stopPropagation();
            e.preventDefault();
            actionsSwipeMoved.current = false;
        }
    };


    // Wrapper for Click to prevent conflicts
    const handleItemClick = (e: React.MouseEvent, item: any, type: 'emoji' | 'category') => {
        // If long press action triggered, block the click event (do not send)
        if (isLongPressTriggered.current) {
            e.preventDefault();
            e.stopPropagation();
            return;
        }

        // If click happens, ensure timer is cleared (prevents "Send then Pop up" ghost issue)
        clearTimer();

        if (type === 'emoji') {
            if (emojiSelectionMode) {
                setSelectedEmojis(prev => {
                    const exists = prev.find(e => e.name === item.name);
                    if (exists) return prev.filter(e => e.name !== item.name);
                    return [...prev, item];
                });
            } else {
                onPanelAction('send-emoji', item);
            }
        } else {
            onPanelAction('select-category', item.id);
        }
    };

    const handleInputFocus = () => {
        setIsInputFocused(true);
        if (!useIOSStandaloneInputFix) return;
        setShowPanel('none');
        const textarea = textareaRef.current;
        if (!textarea) return;
        window.requestAnimationFrame(() => {
            window.requestAnimationFrame(() => {
                if (document.activeElement !== textarea) return;
                try {
                    textarea.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                } catch {
                    // Older iOS builds can throw on unsupported scroll options.
                }
            });
        });
    };

    React.useEffect(() => {
        if (showPanel !== 'emojis') {
            setEmojiSelectionMode(false);
            setSelectedEmojis([]);
        }
    }, [showPanel]);

    React.useEffect(() => {
        if (!emojiSelectionMode) {
            setSelectedEmojis([]);
        }
    }, [emojiSelectionMode]);

    React.useEffect(() => {
        if (emojiSelectionMode) {
            const names = new Set(emojis.map(e => e.name));
            setSelectedEmojis(prev => prev.filter(se => names.has(se.name)));
        }
    }, [emojis]);

    React.useEffect(() => {
        if (!quickToolbarEnabled) setShowApiPresets(false);
    }, [quickToolbarEnabled]);

    const isDiscordStyle = inputStyle === 'discord';
    const isPixelStyle = inputStyle === 'pixel' || chromeStyle === 'pixel';
    const shellClass = acnh
        ? 'bg-[#a8d6bb] border-t-[3px] border-[#86c29a] shadow-[0_-3px_0_rgba(110,160,130,0.18)]'
        : chromeStyle === 'pixel'
        ? 'bg-[#eadfce] border-t-[3px] border-[#8f674a] shadow-[0_-4px_0_rgba(123,90,64,0.15)]'
        : chromeStyle === 'flat'
          ? 'bg-white border-t border-slate-200 shadow-none'
          : chromeStyle === 'floating'
            ? 'bg-white/80 backdrop-blur-2xl border-t border-white/60 shadow-[0_-12px_30px_rgba(148,163,184,0.18)]'
            : 'bg-white/90 backdrop-blur-2xl border-t border-slate-200/50 shadow-[0_-5px_15px_rgba(0,0,0,0.02)]';
    const actionButtonClass = acnh
        ? 'w-11 h-11 shrink-0 rounded-full bg-[#4cb89e] flex items-center justify-center text-white hover:bg-[#43ad93] transition-colors shadow-sm'
        : isPixelStyle
        ? 'w-11 h-11 shrink-0 rounded-[4px] border-2 border-[#8f674a] bg-[#f8f0e0] flex items-center justify-center text-[#8f674a] hover:bg-[#fff7ed] transition-colors'
        : isDiscordStyle
          ? 'w-11 h-11 shrink-0 rounded-full bg-slate-800 flex items-center justify-center text-slate-200 hover:bg-slate-700 transition-colors'
          : 'w-11 h-11 shrink-0 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 hover:bg-slate-200 transition-colors';
    const quickToolbarButtonClass = acnh
        ? 'h-9 w-9 shrink-0 rounded-full text-[#5f806f] flex items-center justify-center active:scale-95 transition-all'
        : isPixelStyle
        ? 'h-9 w-9 shrink-0 rounded-[4px] text-[#8f674a] flex items-center justify-center active:scale-95 transition-all'
        : isDiscordStyle
          ? 'h-9 w-9 shrink-0 rounded-full text-slate-200 flex items-center justify-center active:scale-95 transition-all hover:bg-white/5'
          : 'h-9 w-9 shrink-0 rounded-full text-slate-700 flex items-center justify-center active:scale-95 transition-all hover:bg-slate-100/70';
    const quickToolbarActiveClass = isPixelStyle
        ? 'text-[#b56f4c]'
        : isDiscordStyle
          ? 'text-sky-300'
          : 'text-primary';
    const inputWrapClass =
        acnh
            ? 'bg-[#fbf4de] border-2 border-[#e6dab4] rounded-full'
            :
        inputStyle === 'rounded'
            ? 'bg-slate-100 rounded-full'
            : inputStyle === 'flat'
              ? 'bg-transparent border-b border-slate-200 rounded-none'
              : inputStyle === 'wechat'
                ? 'bg-white border border-slate-200 rounded-full'
                : inputStyle === 'ios'
                  ? 'bg-white/80 border border-white/80 shadow-inner rounded-[26px]'
                  : inputStyle === 'telegram'
                    ? 'bg-white border border-sky-100 rounded-2xl'
                    : inputStyle === 'discord'
                      ? 'bg-slate-800 border border-white/10 rounded-2xl text-white'
                      : inputStyle === 'pixel'
                        ? 'bg-[#f8f0e0] border-2 border-[#8f674a] rounded-[4px]'
                        : 'bg-slate-100 rounded-[24px]';
    const sendButtonClass = acnh
        ? 'w-11 h-11 shrink-0 rounded-full bg-[#f3d06a] text-[#6b5a3e] flex items-center justify-center shadow-md'
        :
        sendButtonStyle === 'pill'
            ? isPixelStyle
                ? 'h-11 min-w-[72px] shrink-0 rounded-[4px] border-2 border-[#8f674a] bg-[#c99872] px-4 text-[11px] font-bold text-[#fff7ed]'
                : 'h-11 min-w-[72px] shrink-0 rounded-full bg-primary px-4 text-[11px] font-bold text-white shadow-lg'
            : sendButtonStyle === 'minimal'
              ? isPixelStyle
                ? 'w-11 h-11 shrink-0 rounded-[4px] border-2 border-[#8f674a] bg-[#c99872] text-[#fff7ed] flex items-center justify-center'
                : isDiscordStyle
                  ? 'w-11 h-11 shrink-0 rounded-full bg-transparent text-sky-300 flex items-center justify-center'
                  : 'w-11 h-11 shrink-0 rounded-full bg-transparent text-primary flex items-center justify-center'
              : isPixelStyle
                ? 'w-11 h-11 shrink-0 rounded-[4px] border-2 border-[#8f674a] bg-[#c99872] text-[#fff7ed] flex items-center justify-center'
                : 'w-11 h-11 shrink-0 rounded-full bg-primary text-white flex items-center justify-center transition-all shadow-lg';
    const panelClass = acnh
        ? 'bg-[#f3ecdc] border-t-[3px] border-[#e0d6c0]'
        : isPixelStyle
        ? 'bg-[#f8f0e0] border-t-2 border-[#8f674a]'
        : isDiscordStyle
          ? 'bg-slate-900/95 border-t border-white/10'
          : 'bg-slate-50 border-t border-slate-200/60';
    const panelTopBarSurfaceClass = acnh
        ? 'bg-[#efe7d4] border-b-2 border-[#e0d6c0]'
        : isPixelStyle
        ? 'bg-[#eadfce] border-b-2 border-[#8f674a]'
        : isDiscordStyle
          ? 'bg-slate-950 border-b border-white/10'
          : 'bg-white border-b border-slate-100';
    const panelTopBarClass = 'h-10 min-w-0 flex-1 flex items-center px-2 gap-2 overflow-x-auto no-scrollbar';
    const inactiveCategoryClass = isPixelStyle
        ? 'bg-[#f3e7d6] text-[#8f674a] border border-[#8f674a]/30'
        : isDiscordStyle
          ? 'bg-slate-800 text-slate-300 border border-white/10'
          : 'bg-slate-100 text-slate-500 border border-transparent';
    const activeCategoryClass = isPixelStyle
        ? 'bg-[#c99872] text-[#fff7ed] font-bold border border-[#8f674a]'
        : isDiscordStyle
          ? 'bg-indigo-500 text-white font-bold border border-indigo-400/60 shadow-sm'
          : 'bg-primary text-white font-bold shadow-sm border border-transparent';
    const categoryAddButtonClass = isPixelStyle
        ? 'w-6 h-6 rounded-full border border-[#8f674a] bg-[#f8f0e0] text-[#8f674a] flex items-center justify-center shrink-0 hover:bg-[#fff7ed]'
        : isDiscordStyle
          ? 'w-6 h-6 rounded-full border border-white/10 bg-slate-800 text-slate-300 flex items-center justify-center shrink-0 hover:bg-slate-700'
          : 'w-6 h-6 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center shrink-0 hover:bg-slate-200';
    const emojiImportTileClass = acnh
        ? 'aspect-square bg-white rounded-2xl border-2 border-dashed border-[#cfc3a6] flex items-center justify-center text-2xl text-[#9f8e68]'
        : isPixelStyle
        ? 'aspect-square bg-[#fff7ed] rounded-2xl border-2 border-dashed border-[#8f674a]/40 flex items-center justify-center text-2xl text-[#8f674a]'
        : isDiscordStyle
          ? 'aspect-square bg-slate-800 rounded-2xl border-2 border-dashed border-slate-700 flex items-center justify-center text-2xl text-slate-400'
          : 'aspect-square bg-slate-100 rounded-2xl border-2 border-dashed border-slate-300 flex items-center justify-center text-2xl text-slate-400';
    const emojiTileClass = acnh
        ? 'bg-white rounded-2xl p-2 border-2 border-[#ece0c8] shadow-sm relative active:scale-95 transition-transform select-none flex flex-col items-center'
        : isPixelStyle
        ? 'bg-[#fff7ed] rounded-2xl p-2 border-2 border-[#8f674a]/20 shadow-sm relative active:scale-95 transition-transform select-none flex flex-col items-center'
        : isDiscordStyle
          ? 'bg-slate-800 rounded-2xl p-2 border border-white/10 shadow-sm relative active:scale-95 transition-transform select-none flex flex-col items-center'
          : 'bg-white rounded-2xl p-2 shadow-sm relative active:scale-95 transition-transform select-none flex flex-col items-center';
    const emojiLabelClass = isPixelStyle
        ? 'text-[#8f674a]'
        : isDiscordStyle
          ? 'text-slate-400'
          : 'text-slate-400';

    const selectedEmojiNames = emojiSelectionMode ? new Set(selectedEmojis.map(se => se.name)) : new Set();
    // [EM-START: chat-role-api-current]
    // “当前”严格按角色保存的 preset id 判断，不再拿 URL/模型反猜全局 API。
    const currentApiPreset = activeApiPresetId
        ? apiPresets.find((preset) => preset.id === activeApiPresetId)
        : undefined;
    const isFollowingMainApi = !currentApiPreset;
    // [EM-END: chat-role-api-current]

    const sendAsVoice = () => {
        const text = input.trim();
        if (!text || !onVoiceSend) return;
        const durationMs = Math.max(1000, text.length * 280);
        onVoiceSend(text, durationMs);
        setInput('');
    };

    return (
        <>
        {emojiSelectionMode && (
            <div className={`fixed inset-0 z-[-1] ${isPixelStyle ? 'bg-[#eadfce]/70 backdrop-blur-[2px]' : isDiscordStyle ? 'bg-slate-950/70 backdrop-blur-[2px]' : 'bg-white/60 backdrop-blur-[2px]'}`} />
        )}
        {/* 辅助提示保持在输入栏外，避免改变社区 CSS 的 > div:first-child / nth-child 目标。 */}
            {suggestedEmojis.length > 0 && (
                <div ref={suggestionsRef} role="region" aria-label="表情包联想"
                    className="sully-chat-emoji-suggestions sully-emoji-suggestions shrink-0 relative z-40 px-4 pb-2 pt-2" style={{ background: F.appBg, color: F.textSecondary }}>
                    <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px]">表情联想 · 点击发送</span>
                        <button type="button" aria-label="收起表情联想" onClick={() => setDismissedSuggestionInput(input)}
                            className="flex h-11 w-11 items-center justify-center" style={{ borderRadius: R.pill, background: F.surface, border: `1px solid ${F.borderSoft}`, boxShadow: S.raisedSoft }}><X size={18} weight="bold" /></button>
                    </div>
                    <div className="flex gap-2 overflow-x-auto overscroll-x-contain pb-1">
                        {suggestedEmojis.map(emoji => (
                            <button key={emoji.name} type="button" aria-label={`发送表情：${emoji.name}`} title={emoji.name}
                                onMouseDown={event => event.preventDefault()}
                                onClick={() => {
                                    setDismissedSuggestionInput(input);
                                    onPanelAction('send-emoji', emoji);
                                    textareaRef.current?.focus({ preventScroll: true });
                                }}
                                className="flex w-16 shrink-0 flex-col items-center gap-1 p-1 active:scale-95" style={{ borderRadius: R.smallCard, background: F.surface, boxShadow: S.raisedSoft }}>
                                <TokenImg value={emoji.url} alt={emoji.name} decoding="async" className="h-12 w-12 object-contain" />
                                <span className="w-full truncate text-center text-[10px]">{emoji.name}</span>
                            </button>
                        ))}
                    </div>
                </div>
            )}
            {autoReplySeconds !== null && !selectionMode && (
                <div className="sully-chat-auto-reply shrink-0 relative z-40 flex min-h-10 items-center justify-center gap-1 px-4 text-xs" style={{ background: F.appBg, color: F.textSecondary }}>
                    <span role="status">即将回复 · {autoReplySeconds} 秒</span>
                    <button type="button" onClick={onCancelAutoReply} className="min-h-11 px-3 font-bold" style={{ color: HUE.indigo.ink }} aria-label="取消自动回复">取消</button>
                </div>
            )}
        <div className={`sully-chat-inputbar ${shellClass} pb-safe shrink-0 z-40 relative`}>
            <input type="file" ref={chatImageInputRef} className="hidden" accept="image/*" multiple onChange={(e) => { void handleImageChange(e, 'chat'); }} />{/* [EM: chat-multi-image] multiple */}
            
            {selectionMode ? (
                <div className={`p-3 flex gap-2 ${isPixelStyle ? 'bg-[#f3e7d6]' : isDiscordStyle ? 'bg-slate-900/60 backdrop-blur-md' : 'bg-white/50 backdrop-blur-md'}`}>
                    {/* [EM-START: multi-select-favorite] */}
                    {onFavoriteSelected && (
                        <button
                            type="button"
                            onClick={onFavoriteSelected}
                            disabled={favoriteSelectedCount === 0}
                            className="flex-1 min-w-0 py-3 font-bold active:scale-95 transition-transform flex items-center justify-center gap-2 disabled:opacity-40"
                            style={{ background: HUE.amber.tint, color: HUE.amber.ink, borderRadius: R.button }}
                        >
                            <Star className="w-5 h-5" weight="bold" />
                            收藏 ({favoriteSelectedCount})
                        </button>
                    )}
                    {/* [EM-END: multi-select-favorite] */}
                    {/* [EM-START: rewrite-bubbles] */}
                    {onRewriteSelected && (
                        <button type="button" onClick={onRewriteSelected} className="flex-1 min-w-0 py-3 font-bold active:scale-95 transition-transform flex items-center justify-center gap-2"
                            style={{ background: HUE.blue.tint, color: HUE.blue.ink, borderRadius: R.button }}>
                            <ArrowsClockwise className="w-5 h-5" weight="bold" />
                            重写
                        </button>
                    )}
                    {/* [EM-END: rewrite-bubbles] */}
                    {onForwardSelected && (
                        <button
                            onClick={() => { onForwardSelected?.(); trackEvent('转发选中的消息'); }}
                            disabled={selectedCount === 0}
                            className={`flex-1 py-3 font-bold rounded-xl shadow-lg active:scale-95 transition-all flex items-center justify-center gap-2 ${selectedCount === 0 ? 'bg-slate-200 text-slate-400 shadow-none' : 'bg-gradient-to-r from-blue-500 to-indigo-500 text-white shadow-blue-200'}`}
                        >
                            <ShareNetwork className="w-5 h-5" weight="bold" />
                            转发 ({selectedCount})
                        </button>
                    )}
                    <button
                        onClick={() => { onDeleteSelected(); trackEvent('批量删除选中的消息'); }}
                        className={`${onForwardSelected ? 'flex-1' : 'w-full'} py-3 bg-red-500 text-white font-bold rounded-xl shadow-lg active:scale-95 transition-transform flex items-center justify-center gap-2`}
                    >
                        <Trash className="w-5 h-5" weight="bold" />
                        删除 ({selectedCount})
                    </button>
                </div>
            ) : (
                <>
                <div className={`sully-chat-composer ${quickToolbarEnabled ? 'mx-auto w-full max-w-[560px] px-4 pt-3 pb-2' : 'p-3 px-4'} flex gap-3 items-end relative`}>
                    {!quickToolbarEnabled && (
                    <button aria-label="聊天功能" aria-expanded={showPanel === 'actions'} onClick={() => setShowPanel(showPanel === 'actions' ? 'none' : 'actions')} className={`sully-chat-actions-button ${actionButtonClass}`}>
                        <span style={{ display: 'inline-flex', transition: 'transform 300ms cubic-bezier(0.34, 1.56, 0.64, 1)', transform: showPanel === 'actions' ? 'rotate(45deg)' : 'rotate(0deg)' }}>
                            <Plus className="w-6 h-6" weight="bold" />
                        </span>
                    </button>
                    )}
                    <div className={`sully-chat-input-wrap flex-1 min-w-0 flex items-center px-1 transition-all relative ${useIOSStandaloneInputFix ? 'overflow-visible' : 'overflow-hidden'} ${inputWrapClass} ${isPixelStyle ? 'focus-within:bg-[#fff7ed]' : isDiscordStyle ? 'focus-within:bg-slate-800 focus-within:border-white/20' : 'border border-transparent focus-within:bg-white focus-within:border-primary/30'}`}>
                        <textarea
                            ref={textareaRef}
                            rows={1}
                            value={input}
                            onChange={(e) => setInput(e.target.value)}
                            onKeyDown={handleKeyDown}
                            onFocus={handleInputFocus}
                            onBlur={() => setIsInputFocused(false)}
                            onCompositionStart={() => setIsComposing(true)}
                            onCompositionEnd={() => setIsComposing(false)}
                            inputMode="text"
                            enterKeyHint={enterToSend ? 'send' : 'enter'}
                            autoCorrect="on"
                            autoCapitalize="sentences"
                            className={`sully-chat-textarea flex-1 min-w-0 bg-transparent px-4 py-3 ${useIOSStandaloneInputFix ? 'text-[16px]' : 'text-[15px]'} resize-none max-h-24 no-scrollbar ${isDiscordStyle ? 'text-white placeholder:text-slate-500' : isPixelStyle ? 'text-[#6a4c35] placeholder:text-[#9b8677]' : ''}`}
                            placeholder="Message..."
                            style={{ height: 'auto' }}
                        />
                        {!quickToolbarEnabled && (
                        <button onClick={() => setShowPanel(showPanel === 'emojis' ? 'none' : 'emojis')} className={`p-2 shrink-0 ${isDiscordStyle ? 'text-slate-400 hover:text-sky-300' : isPixelStyle ? 'text-[#8f674a] hover:text-[#a16207]' : 'text-slate-400 hover:text-primary'}`}>
                            <Smiley className="w-6 h-6" weight="regular" />
                        </button>
                        )}
                    </div>
                    {/* [EM-START: voice-send-button] 语音条发送按钮 — 有 onVoiceSend 时才显示，有文字时才可点 */}
                    {onVoiceSend && !quickToolbarEnabled && (
                        <button
                            type="button"
                            disabled={!input.trim()}
                            onClick={sendAsVoice}
                            className={`shrink-0 w-10 h-10 rounded-full flex items-center justify-center transition-all select-none ${
                                input.trim()
                                    ? isDiscordStyle ? 'text-sky-400' : isPixelStyle ? 'text-[#8f674a]' : 'text-primary'
                                    : 'text-slate-300 cursor-not-allowed'
                            }`}
                        >
                            <Microphone className="w-5 h-5" weight={input.trim() ? 'fill' : 'regular'} />
                        </button>
                    )}
                    {/* [EM-END: voice-send-button] */}

                    <button
                        ref={sendButtonRef}
                        type="button"
                        onPointerDown={e => {
                            // 保留点下时的发送模式与光标，避免 blur 先于 click 把这一下变成生成。
                            if (canEndEditing && isInputFocused && e.button === 0) e.preventDefault();
                        }}
                        onClick={isStopButton ? onStopReply : isGenerateButton ? onGenerate : onSend} // [EM: reply-stop]
                        disabled={primaryButtonDisabled}
                        aria-label={isStopButton ? '停止回复' : isGenerateButton ? (isTyping ? '正在生成回复' : '生成回复') : '发送文字'}
                        title={isStopButton ? '停止这一轮回复，已经显示的会留下' : isGenerateButton ? (isTyping ? '正在生成回复' : '让对方回复已发送的消息') : '发送文字'}
                        className={`sully-chat-send-button ${sendButtonClass} ${primaryButtonDisabled ? 'opacity-45 shadow-none' : ''}`}
                    >
                        {sendButtonStyle === 'pill'
                            ? <span>{isStopButton ? '停止' : isGenerateButton ? (isTyping ? '生成中' : '生成') : '发送'}</span>
                            : isStopButton
                                ? <Stop className="w-5 h-5" weight="fill" />
                            : isGenerateButton
                                ? <Lightning className={`w-5 h-5 ${isTyping ? 'animate-pulse' : ''}`} weight="fill" />
                                : <PaperPlaneTilt className="w-5 h-5" weight="fill" />}
                    </button>

                    {emojiSelectionMode && (
                        <div className={`absolute inset-0 z-10 ${isPixelStyle ? 'bg-[#eadfce]/70 backdrop-blur-[2px]' : isDiscordStyle ? 'bg-slate-950/70 backdrop-blur-[2px]' : 'bg-white/60 backdrop-blur-[2px]'}`} />
                    )}
                </div>
                {quickToolbarEnabled && (
                    <div className="sully-chat-quick-toolbar mx-auto w-full max-w-[540px] px-6 pt-0.5 pb-3">
                        <div className="flex items-center justify-between gap-2">
                            <button
                                type="button"
                                aria-label="发送语音"
                                disabled={!onVoiceSend || !input.trim()}
                                onClick={sendAsVoice}
                                className={`${quickToolbarButtonClass} ${input.trim() && onVoiceSend ? '' : 'opacity-45 cursor-not-allowed'}`}
                            >
                                <Microphone className="h-6 w-6" weight={input.trim() && onVoiceSend ? 'regular' : 'light'} />
                            </button>
                            <button
                                type="button"
                                aria-label="选择照片、相机或文件"
                                onClick={() => {
                                    setShowApiPresets(false);
                                    setShowPanel('none');
                                    chatImageInputRef.current?.click();
                                }}
                                className={quickToolbarButtonClass}
                            >
                                <Image className="h-6 w-6" weight="light" />
                            </button>
                            <button
                                type="button"
                                aria-label="打开日程与情绪"
                                onClick={() => {
                                    setShowApiPresets(false);
                                    setShowPanel('none');
                                    onPanelAction('schedule');
                                }}
                                className={quickToolbarButtonClass}
                            >
                                <CalendarBlank className="h-6 w-6" weight="light" />
                            </button>
                            <button
                                type="button"
                                aria-label="切换 API 预设"
                                onClick={() => {
                                    setShowPanel('none');
                                    setShowApiPresets(v => !v);
                                }}
                                className={`${quickToolbarButtonClass} ${showApiPresets ? quickToolbarActiveClass : ''}`}
                            >
                                <MagicWand className="h-6 w-6" weight={showApiPresets ? 'regular' : 'light'} />
                            </button>
                            <button
                                type="button"
                                aria-label="打开表情"
                                onClick={() => {
                                    setShowApiPresets(false);
                                    setShowPanel(showPanel === 'emojis' ? 'none' : 'emojis');
                                }}
                                className={`${quickToolbarButtonClass} ${showPanel === 'emojis' ? quickToolbarActiveClass : ''}`}
                            >
                                <Smiley className="h-6 w-6" weight={showPanel === 'emojis' ? 'regular' : 'light'} />
                            </button>
                            <button
                                type="button"
                                aria-label="打开更多功能"
                                onClick={() => {
                                    setShowApiPresets(false);
                                    setShowPanel(showPanel === 'actions' ? 'none' : 'actions');
                                }}
                                className={`${quickToolbarButtonClass} ${showPanel === 'actions' ? quickToolbarActiveClass : ''}`}
                            >
                                <Plus className="h-6 w-6" weight="light" />
                            </button>
                        </div>
                    </div>
                )}
                </>
            )}

            {/* Panels — always mounted, height transitions for smooth open/close */}
            {!selectionMode && (
                <div
                    className={`sully-chat-panel ${panelClass} overflow-hidden relative z-0 flex flex-col will-change-[height]`}
                    style={{ height: (showPanel !== 'none' || showApiPresets) ? '18rem' : '0px', transition: 'height 340ms cubic-bezier(0.34, 1.56, 0.64, 1)' }}
                >
                    {quickToolbarEnabled && showApiPresets && (
                        <div className="sully-chat-api-presets flex min-h-0 flex-1 flex-col overflow-hidden">
                            <div className={`relative flex shrink-0 ${panelTopBarSurfaceClass}`}>
                                <div className={panelTopBarClass}>
                                    <span className={`px-2 text-[10px] font-bold uppercase tracking-wider ${
                                        isPixelStyle ? 'text-[#8f674a]' :
                                        isDiscordStyle ? 'text-slate-400' :
                                        'text-slate-400'
                                    }`}>API 预设</span>
                                </div>
                            </div>
                            <div className="flex-1 overflow-y-auto p-4">
                                {/* [EM-START: chat-role-api-follow-main] */}
                                <button
                                    type="button"
                                    onClick={() => {
                                        onFollowMainApi?.();
                                        setShowApiPresets(false);
                                    }}
                                    className={`mb-2 flex w-full items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left text-[13px] transition-all active:scale-[0.98] ${
                                        isFollowingMainApi
                                            ? isPixelStyle ? 'bg-[#c99872] text-[#fff7ed]' : isDiscordStyle ? 'bg-indigo-500/80 text-white' : 'bg-primary/10 text-primary'
                                            : isPixelStyle ? 'text-[#8f674a] hover:bg-[#fff7ed]' : isDiscordStyle ? 'text-slate-200 hover:bg-slate-800' : 'text-slate-600 hover:bg-white'
                                    }`}
                                >
                                    <span className="font-bold">跟随主 API</span>
                                    {isFollowingMainApi && <span className="shrink-0 text-[11px] font-bold">当前</span>}
                                </button>
                                {/* [EM-END: chat-role-api-follow-main] */}
                                {apiPresets.length === 0 ? (
                                    <div className={`px-2 py-3 text-[11px] ${isDiscordStyle ? 'text-slate-400' : isPixelStyle ? 'text-[#8f674a]' : 'text-slate-400'}`}>暂无预设，先去设置里保存当前 API 配置。</div>
                                ) : groupApiPresets(apiPresets).map(section => <React.Fragment key={section.group || '__ungrouped'}>{/* [EM: api-preset-group] */}
                                {section.group && <div className={`px-2 pb-1 pt-2 text-[11px] font-bold ${isDiscordStyle ? 'text-slate-400' : isPixelStyle ? 'text-[#8f674a]' : 'text-slate-400'}`}>{section.group}</div>}{/* [EM: api-preset-group] */}
                                {section.presets.map((preset) => {
                                    const isActive = preset.id === currentApiPreset?.id;
                                    return (
                                        <button
                                            key={preset.id}
                                            type="button"
                                            onClick={() => {
                                                onApiPresetSelect?.(preset);
                                                setShowApiPresets(false);
                                            }}
                                            className={`mb-2 flex w-full items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left text-[13px] transition-all active:scale-[0.98] ${
                                                isActive
                                                    ? isPixelStyle ? 'bg-[#c99872] text-[#fff7ed]' : isDiscordStyle ? 'bg-indigo-500/80 text-white' : 'bg-primary/10 text-primary'
                                                    : isPixelStyle ? 'text-[#8f674a] hover:bg-[#fff7ed]' : isDiscordStyle ? 'text-slate-200 hover:bg-slate-800' : 'text-slate-600 hover:bg-white'
                                            }`}
                                        >
                                            <span className="min-w-0">
                                                <span className="block truncate font-bold">{preset.name}</span>
                                                <span className="block truncate text-[11px] opacity-65">{preset.config.model}</span>
                                            </span>
                                            {isActive && <span className="shrink-0 text-[11px] font-bold">当前</span>}
                                        </button>
                                    );
                                })}
                                </React.Fragment>)}{/* [EM: api-preset-group] */}
                            </div>
                        </div>
                    )}
                    
                    {/* Emojis Panel with Categories */}
                    {showPanel === 'emojis' && (
                        <>
                            {/* Categories Bar */}
                            <div className={`relative flex shrink-0 ${panelTopBarSurfaceClass}`}>
                                {/* touch-action: pan-x —— 显式告诉浏览器"从分组 chip 上起手的触摸就是横向滚动"，
                                    防止 chip 的长按/点击手势让部分浏览器犹豫而吞掉滑动（分组多时滑不到末尾的 +） */}
                                <div className={panelTopBarClass} style={{ touchAction: 'pan-x' }}>
                                    {categories.map(cat => (
                                        <button
                                            key={cat.id}
                                            onClick={(e) => handleItemClick(e, cat, 'category')}
                                            // Long press handlers for Categories
                                            onTouchStart={(e) => handleTouchStart(cat, 'category', e)}
                                            onTouchMove={handleTouchMove}
                                            onTouchEnd={handleTouchEnd}
                                            onMouseDown={(e) => handleTouchStart(cat, 'category', e)}
                                            onMouseMove={handleTouchMove}
                                            onMouseUp={handleTouchEnd}
                                            onMouseLeave={handleTouchEnd}
                                            onContextMenu={(e) => e.preventDefault()}
                                            className={`px-3 py-1 text-xs rounded-full whitespace-nowrap shrink-0 transition-all select-none flex items-center gap-1 ${activeCategory === cat.id ? activeCategoryClass : inactiveCategoryClass}`}
                                        >
                                            {cat.name}
                                            {cat.allowedCharacterIds && cat.allowedCharacterIds.length > 0 && (
                                                <Lock className="w-3 h-3 opacity-60" weight="bold" />
                                            )}
                                        </button>
                                    ))}
                                    <button onClick={() => onPanelAction('add-category')} className={categoryAddButtonClass}>+</button>
                                </div>
                                {emojiSelectionMode ? (
                                    <div 
                                        className={`absolute inset-0 z-10 flex items-center justify-end px-3 ${
                                            isPixelStyle ? 'bg-[#eadfce]/70 backdrop-blur-[2px]' : 
                                            isDiscordStyle ? 'bg-slate-950/70 backdrop-blur-[2px]' : 
                                            'bg-white/60 backdrop-blur-[2px]'
                                        }`}
                                    >
                                        <button
                                            onClick={(e) => { e.stopPropagation(); setEmojiSelectionMode(false); }} 
                                            className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors shadow-sm ${
                                                isPixelStyle ? 'bg-[#c99872] text-[#fff7ed] hover:bg-[#b07d57]' :
                                                isDiscordStyle ? 'bg-slate-700 text-slate-300 hover:bg-slate-600' :
                                                'bg-slate-200/80 text-slate-600 hover:bg-slate-300'
                                            }`}
                                        >
                                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className="w-3.5 h-3.5">
                                              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                                            </svg>
                                        </button>
                                    </div>
                                ) : (
                                    /* 编辑按钮占据独立列，滚动区在它左侧结束，末尾的 + 不会再被覆盖。 */
                                    <div className="flex h-10 shrink-0 items-center pl-1 pr-3">
                                        <button
                                            onClick={(e) => { e.stopPropagation(); setEmojiSelectionMode(true); }}
                                            aria-label="批量管理表情"
                                            className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors shadow-sm ${
                                                isPixelStyle ? 'bg-[#c99872] text-[#fff7ed] hover:bg-[#b07d57]' :
                                                isDiscordStyle ? 'bg-slate-700 text-slate-300 hover:bg-slate-600' :
                                                'bg-white/90 text-slate-600 hover:bg-slate-100 backdrop-blur-sm border border-slate-200/50'
                                            }`}
                                        >
                                            <PencilSimple className="w-3.5 h-3.5" weight="bold" />
                                        </button>
                                    </div>
                                )}
                            </div>

                            <div className="flex-1 overflow-y-auto no-scrollbar p-4">
                                {/* 4 列 → 5 列：面板缩略图整体缩小一档（吸收社区美化的共识密度）。
                                    已用自定义 CSS（.sully-chat-panel button img 定宽 !important）的用户不受影响。 */}
                                <div className="grid grid-cols-5 gap-2">
                                    {emojiSelectionMode ? (
                                        <button
                                            onClick={() => {
                                                if (selectedEmojis.length > 0) {
                                                    onPanelAction('delete-emoji-req', selectedEmojis);
                                                }
                                            }} 
                                            disabled={selectedEmojis.length === 0}
                                            aria-label="删除选中的表情"
                                            className={`${emojiImportTileClass} !bg-red-50 !border-red-400 !text-red-500 ${selectedEmojis.length === 0 ? 'opacity-40 cursor-not-allowed' : 'active:scale-95'}`}
                                        >
                                            <Trash className="w-8 h-8" weight="fill" />
                                        </button>
                                    ) : (
                                        <button onClick={() => onPanelAction('emoji-import')} className={emojiImportTileClass}>+</button>
                                    )}
                                    {visibleEmojis.map((e) => {
                                        const isSelected = selectedEmojiNames.has(e.name);
                                        return (
                                        <button
                                            // name 是表情库主键；不同表情可共用 URL / 去重后的 Blob 令牌。
                                            // 用图片地址当记录 key 会冲突，切分组/翻页时残留、复制旧格子。
                                            key={e.name}
                                            onClick={(ev) => handleItemClick(ev, e, 'emoji')}
                                            aria-pressed={emojiSelectionMode ? isSelected : undefined}
                                            // Long press handlers for Emojis
                                            onTouchStart={(ev) => handleTouchStart(e, 'emoji', ev)}
                                            onTouchMove={handleTouchMove}
                                            onTouchEnd={handleTouchEnd}
                                            onMouseDown={(ev) => handleTouchStart(e, 'emoji', ev)}
                                            onMouseMove={handleTouchMove}
                                            onMouseUp={handleTouchEnd}
                                            onMouseLeave={handleTouchEnd}
                                            onContextMenu={(ev) => ev.preventDefault()}
                                            className={`${emojiTileClass} ${isSelected ? '!border-blue-500' : ''}`}
                                        >
                                            <div className="aspect-square w-full">
                                                {/* 换图仍重建 img，避免新图解码前残留旧位图；分页和懒加载照旧。 */}
                                                <TokenImg key={e.url} value={e.url} loading="lazy" decoding="async" className="sully-emoji-thumb w-full h-full object-contain pointer-events-none" />
                                            </div>
                                            <span className={`text-[9px] truncate w-full text-center mt-0.5 leading-tight pointer-events-none ${emojiLabelClass}`}>{e.name}</span>
                                            {isSelected && <div className="absolute inset-0 bg-blue-500/20 rounded-2xl pointer-events-none border-2 border-blue-500" />}
                                        </button>
                                        );
                                    })}
                                </div>
                                {emojiPageCount > 1 && (
                                    <div className={`py-3 flex items-center justify-center gap-3 text-[10px] ${emojiLabelClass}`}>
                                        <button
                                            type="button"
                                            aria-label="上一页表情"
                                            disabled={emojiPage === 0}
                                            onClick={() => setEmojiPage(page => Math.max(0, page - 1))}
                                            className="w-8 h-7 rounded-full border border-current/20 disabled:opacity-30 active:scale-95"
                                        >
                                            ‹
                                        </button>
                                        <span>
                                            {emojiPage + 1}/{emojiPageCount} 页 · {emojiPageStart + 1}-{Math.min(emojiPageStart + EMOJI_PAGE_SIZE, emojis.length)}/{emojis.length}
                                        </span>
                                        <button
                                            type="button"
                                            aria-label="下一页表情"
                                            disabled={emojiPage >= emojiPageCount - 1}
                                            onClick={() => setEmojiPage(page => Math.min(emojiPageCount - 1, page + 1))}
                                            className="w-8 h-7 rounded-full border border-current/20 disabled:opacity-30 active:scale-95"
                                        >
                                            ›
                                        </button>
                                    </div>
                                )}
                            </div>
                        </>
                    )}

                    {/* Actions Panel：外部提供 actionsContent 时整体替换内置双页网格 */}
                    {showPanel === 'actions' && actionsContent && (
                        <div className="overflow-y-auto no-scrollbar">
                            {actionsContent}
                        </div>
                    )}
                    {/* Actions Panel (paginated: page 0 = 内置功能, page 1 = 外部服务, page 2 = 更多) */}
                    {showPanel === 'actions' && !actionsContent && (
                        <div
                            className="actions-panel overflow-y-auto no-scrollbar"
                            onTouchStart={handleActionsSwipeStart}
                            onTouchMove={handleActionsSwipeMove}
                            onTouchEnd={handleActionsSwipeEnd}
                            onClickCapture={handleActionsClickCapture}
                        >
                          <div className={`p-6 grid grid-cols-4 gap-8 ${actionsPage === 0 ? '' : 'hidden'}`}>

                            {/* 见面：直接跳到该角色的见面模式（等同于进见面 App 并点击该角色） */}
                            <button onClick={() => onPanelAction('meetup')} className={`flex flex-col items-center gap-2 active:scale-95 transition-transform ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}>
                                <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${isDiscordStyle ? 'bg-slate-800 text-violet-300 border-violet-400/20' : 'bg-violet-50 text-violet-500 border-violet-100'}`}>
                                    <Sparkle className="w-6 h-6" weight="fill" />
                                </div>
                                <span className="text-xs font-bold">见面</span>
                            </button>

                            <button onClick={() => onPanelAction('transfer')} className={`flex flex-col items-center gap-2 active:scale-95 transition-transform ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}>
                                {acnh ? <AcnhActionTile kind="transfer" /> : (
                                <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${isDiscordStyle ? 'bg-slate-800 text-orange-300 border-orange-400/20' : 'bg-orange-50 text-orange-400 border-orange-100'}`}>
                                    <Money className="w-6 h-6" weight="bold" />
                                </div>)}
                                <span className="text-xs font-bold">转账</span>
                            </button>
                            
                            <button onClick={() => onPanelAction('poke')} className={`flex flex-col items-center gap-2 tool-btn ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}>
                                {acnh ? <AcnhActionTile kind="poke" /> : (
                                <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${isDiscordStyle ? 'bg-slate-800 border-sky-400/20' : 'bg-sky-50 border-sky-100'}`}><img src="https://cdnjs.cloudflare.com/ajax/libs/twemoji/14.0.2/72x72/1f449.png" alt="poke" className="w-6 h-6" /></div>)}
                                <span className="text-xs font-bold">戳一戳</span>
                            </button>
                            
                            {/* [EM: toolbar-reorder] 2026-10-22 阿萌定：第一页放常用的——烛下、收藏夹、贴贴；记忆归档、日程/情绪、写 Notion 挪到第二页，提示音搬进聊天设置 */}
                            <button onClick={() => chatImageInputRef.current?.click()} className={`flex flex-col items-center gap-2 tool-btn ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}>
                                {acnh ? <AcnhActionTile kind="image" /> : (
                                <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${isDiscordStyle ? 'bg-slate-800 text-pink-300 border-pink-400/20' : 'bg-pink-50 text-pink-400 border-pink-100'}`}>
                                    <Image className="w-6 h-6" weight="bold" />
                                </div>)}
                                <span className="text-xs font-bold">相册</span>
                            </button>

                            {/* Regenerate Button */}
                            <button onClick={onReroll} disabled={!canReroll} className={`flex flex-col items-center gap-2 tool-btn ${canReroll ? (isDiscordStyle ? 'text-slate-200' : 'text-slate-600') : 'text-slate-300 opacity-50'}`}>
                                {acnh ? <AcnhActionTile kind="regenerate" /> : (
                                <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${canReroll ? (isDiscordStyle ? 'bg-slate-800 text-emerald-300 border-emerald-400/20' : 'bg-emerald-50 text-emerald-400 border-emerald-100') : (isDiscordStyle ? 'bg-slate-800 text-slate-600 border-white/10' : 'bg-slate-50 text-slate-300 border-slate-100')}`}>
                                    <ArrowsClockwise className="w-6 h-6" weight="bold" />
                                </div>)}
                                <span className="text-xs font-bold">重新生成</span>
                            </button>

                            {/* [EM-START: deep-talk] 烛下：点一支蜡烛，邀请 TA 认真聊一次 */}
                            <button onClick={() => onPanelAction('deep-talk')} className={`flex flex-col items-center gap-2 tool-btn ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}>
                              <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${acnh ? 'bg-white/70 border-[#e6dab4] text-[#8f674a]' : isDiscordStyle ? 'bg-slate-800 text-indigo-300 border-indigo-400/20' : 'bg-indigo-50 text-indigo-500 border-indigo-100'}`}>
                                <svg viewBox="0 0 24 32" className="w-6 h-7" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                  <path d="M12 2.6c-2.3 3.1-3.1 4.7-3.1 6.4 0 1.8 1.4 3.2 3.1 3.2s3-1.3 3-3.1c0-1.8-.8-3.3-3-6.5z" />
                                  <path d="M12 12.4v2.1M8.3 14.9c.1 4.3 0 9.2.2 13.1M15.8 14.7c-.2 4.4-.1 9.4 0 13.3M8.2 15c2.5-.5 5.2-.4 7.7-.3M4.8 28.3c4.7.5 9.8.3 14.4 0" />
                                </svg>
                              </div>
                              <span className="text-xs font-bold">烛下</span>
                            </button>
                            {/* [EM-END: deep-talk] */}
                            <button
                              onClick={() => onPanelAction('favorites')}
                              className={`flex flex-col items-center gap-2 tool-btn ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}
                            >
                              <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${acnh ? 'bg-white/70 border-[#e6dab4] text-[#d89b2b]' : isDiscordStyle ? 'bg-slate-800 text-amber-300 border-amber-400/20' : 'bg-amber-50 text-amber-500 border-amber-100'}`}>
                                  <Star className="w-6 h-6" weight="fill" />
                              </div>
                              <span className="text-xs font-bold">收藏夹</span>
                            </button>
                            {/* [EM-START: char-drives-private] 贴贴：她自己说开始 / 结束两个人的时间，mini 那边心跳闭嘴 */}
                            {activeCharacterId && (
                              <PrivateMomentButton
                                charId={activeCharacterId}
                                textClassName={acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}
                                tileClassName={active => `w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${active
                                  ? (isDiscordStyle ? 'bg-rose-500/20 text-rose-300 border-rose-400/40' : 'bg-rose-100 text-rose-600 border-rose-200')
                                  : (isDiscordStyle ? 'bg-slate-800 text-rose-300 border-rose-400/20' : 'bg-rose-50 text-rose-500 border-rose-100')}`}
                                onDone={() => setShowPanel('none')}
                              />
                            )}
                            {/* [EM-END: char-drives-private] */}



                          </div>

                          {/* [EM-START: chat-settings-toolbar] 常用工具收成两页，设置迁入独立页面 */}
                          <div className={`p-6 grid grid-cols-4 gap-8 ${actionsPage === 1 ? '' : 'hidden'}`}>
                            <button onClick={() => onPanelAction('archive')} className={`flex flex-col items-center gap-2 tool-btn ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}>
                                {acnh ? <AcnhActionTile kind="archive" /> : (
                                <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${isDiscordStyle ? 'bg-slate-800 text-indigo-300 border-indigo-400/20' : 'bg-indigo-50 text-indigo-400 border-indigo-100'}`}>
                                    <BookOpenText className="w-6 h-6" weight="bold" />
                                </div>)}
                                <span className="text-xs font-bold">{isSummarizing ? '归档中...' : '记忆归档'}</span>
                            </button>

                            {/* Schedule Button */}
                            <button onClick={() => onPanelAction('schedule')} className={`flex flex-col items-center gap-2 tool-btn ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}>
                                {acnh ? <AcnhActionTile kind="schedule" /> : (
                                <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${isDiscordStyle ? 'bg-slate-800 text-cyan-300 border-cyan-400/20' : 'bg-cyan-50 text-cyan-500 border-cyan-100'}`}>
                                    <CalendarBlank className="w-6 h-6" weight="bold" />
                                </div>)}
                                <span className="text-xs font-bold">日程/情绪</span>
                            </button>

                            {/* [EM-START: notion-diary-button] 写 Notion 日记 */}
                            <button onClick={() => onPanelAction('notion-diary-quick')} className={`flex flex-col items-center gap-2 tool-btn ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}>
                                <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${isDiscordStyle ? 'bg-slate-800 text-amber-300 border-amber-400/20' : 'bg-amber-50 text-amber-500 border-amber-100'}`}>
                                    <NotePencil className="w-6 h-6" weight="bold" />
                                </div>
                                <span className="text-xs font-bold">写 Notion</span>
                            </button>
                            {/* [EM-END: notion-diary-button] */}
                            {/* EM: Intiface 硬件 — 连接/断开按钮 */}
                            {(() => {
                              const isConnected = intifaceClient.connected;
                              const isConnecting = intifaceClient.status === 'connecting';
                              const deviceReady = isConnected && intifaceClient.devices.length > 0;
                              return (
                                <button
                                  onClick={() => {
                                    if (isConnected) {
                                      intifaceClient.disconnect();
                                    } else if (!isConnecting) {
                                      const url = localStorage.getItem('intiface-url') || 'ws://localhost:12345';
                                      intifaceClient.connect(url);
                                    }
                                    onPanelAction('close');
                                  }}
                                  disabled={isConnecting}
                                  className={`flex flex-col items-center gap-2 tool-btn ${isDiscordStyle ? 'text-slate-200' : 'text-slate-600'} ${isConnecting ? 'opacity-50' : ''}`}
                                >
                                  <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border relative ${
                                    deviceReady
                                      ? (isDiscordStyle ? 'bg-violet-500/20 text-violet-300 border-violet-400/40' : 'bg-violet-100 text-violet-600 border-violet-200')
                                      : isConnecting
                                        ? (isDiscordStyle ? 'bg-amber-500/20 text-amber-300 border-amber-400/40' : 'bg-amber-50 text-amber-500 border-amber-100')
                                        : (isDiscordStyle ? 'bg-slate-800 text-violet-300 border-violet-400/20' : 'bg-violet-50 text-violet-500 border-violet-100')
                                  }`}>
                                    <GameController className="w-6 h-6" weight="bold" />
                                    {deviceReady && <span className={`absolute -top-1 -right-1 w-3 h-3 rounded-full border-2 ${isDiscordStyle ? 'bg-emerald-400 border-slate-900' : 'bg-emerald-500 border-white'}`} />}
                                  </div>
                                  <span className="text-xs font-bold">{deviceReady ? '断开' : isConnecting ? '连接中…' : '连接设备'}</span>
                                </button>
                              );
                            })()}
                            {/* 记忆链接：聊天工具入口，不单独占一整块。 */}
                            <button
                              onClick={() => onPanelAction('memory-link')}
                              className={`flex flex-col items-center gap-2 active:scale-95 transition-transform ${acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}`}
                            >
                              <span className={`w-14 h-14 rounded-2xl grid place-items-center shadow-sm border ${acnh ? 'bg-white/70 border-[#e6dab4] text-[#8f674a]' : isDiscordStyle ? 'bg-slate-800 text-purple-300 border-purple-400/20' : 'bg-purple-50 text-purple-500 border-purple-100'}`}>
                                <LinkSimple className="w-6 h-6" weight="bold" />
                              </span>
                              <span className="text-xs font-bold">记忆链接</span>
                            </button>
                            {/* [EM-START: ooc] 出戏跟模型说话：说明、写好「// 」、管钉住的 */}
                            {activeCharacterId && (
                              <OocButton
                                charId={activeCharacterId}
                                textClassName={acnh ? 'text-[#725d42]' : isDiscordStyle ? 'text-slate-200' : 'text-slate-600'}
                                tileClassName={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${isDiscordStyle ? 'bg-slate-800 text-slate-300 border-white/10' : 'bg-slate-50 text-slate-500 border-slate-200'}`}
                                onStart={() => {
                                  setShowPanel('none');
                                  setInput(input.startsWith('//') ? input : `// ${input}`);
                                  requestAnimationFrame(() => textareaRef.current?.focus({ preventScroll: true }));
                                }}
                              />
                            )}
                            {/* [EM-END: ooc] */}
                          </div>

                          {/* 翻页指示器 */}
                          <div className="flex items-center justify-center gap-3 pb-3 -mt-2">
                            <button
                              type="button"
                              aria-label="第 1 页"
                              onClick={() => setActionsPage(0)}
                              className={`w-2 h-2 rounded-full transition-all ${actionsPage === 0 ? (isDiscordStyle ? 'bg-slate-200 w-5' : 'bg-slate-500 w-5') : (isDiscordStyle ? 'bg-slate-600' : 'bg-slate-300')}`}
                            />
                            <button
                              type="button"
                              aria-label="第 2 页"
                              onClick={() => setActionsPage(1)}
                              className={`w-2 h-2 rounded-full transition-all ${actionsPage === 1 ? (isDiscordStyle ? 'bg-slate-200 w-5' : 'bg-slate-500 w-5') : (isDiscordStyle ? 'bg-slate-600' : 'bg-slate-300')}`}
                            />

                          </div>
                        </div>
                     )}
                     {/* [EM-END: chat-settings-toolbar] */}
                     {showPanel === 'chars' && (
                        <div className="p-5 space-y-6 overflow-y-auto no-scrollbar">
                            <div>
                                <button
                                    type="button"
                                    onClick={() => setIsBubbleSectionOpen(prev => !prev)}
                                    aria-expanded={isBubbleSectionOpen}
                                    className="w-full flex items-center justify-between gap-3 px-1 py-1 text-left"
                                >
                                    <span>
                                        <span className="block text-xs font-bold text-slate-400 tracking-wider uppercase">气泡样式 · 当前角色</span>
                                        <span className="block mt-1 text-[10px] text-slate-400">{isBubbleSectionOpen ? '选择或管理当前角色的气泡' : '已折叠 · 点此展开'}</span>
                                    </span>
                                    <span className={`text-slate-400 transition-transform ${isBubbleSectionOpen ? 'rotate-180' : ''}`} aria-hidden>⌄</span>
                                </button>
                                {isBubbleSectionOpen && <div className="mt-3">
                                <div className="flex justify-end px-1 mb-2">
                                    <span className="text-[10px] text-slate-400">新气泡去「气泡工坊」App 制作</span>
                                </div>
                                {customThemes.length > 6 && (
                                    <input
                                        value={bubbleSearch}
                                        onChange={e => setBubbleSearch(e.target.value)}
                                        placeholder="搜索我的气泡…"
                                        className="w-full mb-2.5 px-3 py-2 rounded-xl bg-white/70 border border-slate-200 text-xs focus:outline-none focus:border-indigo-300"
                                    />
                                )}
                                <div className="flex flex-wrap gap-2 px-1 max-h-48 overflow-y-auto no-scrollbar pb-1">
                                    {(bubbleSearch.trim() ? [] : Object.values(PRESET_THEMES)).map(t => (
                                        <button key={t.id} onClick={() => onUpdateTheme(t.id)} className={`flex items-center gap-1.5 px-3.5 py-2 rounded-2xl text-xs font-bold border transition-all ${activeThemeId === t.id ? 'bg-primary text-white border-primary shadow-md' : 'bg-white border-slate-200 text-slate-600'}`}>
                                            <span className="flex -space-x-1">
                                                <span className="w-3 h-3 rounded-full border border-white/80 shadow-sm" style={{ background: t.user?.backgroundColor || '#6366f1' }} />
                                                <span className="w-3 h-3 rounded-full border border-white/80 shadow-sm" style={{ background: t.ai?.backgroundColor || '#ffffff' }} />
                                            </span>
                                            {t.name}
                                            {activeThemeId === t.id && <span aria-hidden>✓</span>}
                                        </button>
                                    ))}
                                    {customThemes
                                        .filter(t => !bubbleSearch.trim() || (t.name || '').toLowerCase().includes(bubbleSearch.trim().toLowerCase()))
                                        .map(t => {
                                            const inUseCount = characters.filter(c => (c as any).bubbleStyle === t.id).length;
                                            const pendingDelete = pendingDeleteThemeId === t.id;
                                            return (
                                                <div key={t.id} className={`flex items-center rounded-2xl border transition-all overflow-hidden ${activeThemeId === t.id ? 'bg-indigo-500 border-indigo-500 text-white shadow-md' : 'bg-indigo-50 border-indigo-100 text-indigo-600'}`}>
                                                    <button onClick={() => onUpdateTheme(t.id)} className="flex items-center gap-1.5 pl-3.5 pr-1.5 py-2 text-xs font-bold active:scale-95 transition-transform">
                                                        <span className="flex -space-x-1">
                                                            <span className="w-3 h-3 rounded-full border border-white/80 shadow-sm" style={{ background: t.user?.backgroundColor || '#6366f1' }} />
                                                            <span className="w-3 h-3 rounded-full border border-white/80 shadow-sm" style={{ background: t.ai?.backgroundColor || '#ffffff' }} />
                                                        </span>
                                                        {t.name}
                                                        {activeThemeId === t.id && <span aria-hidden>✓</span>}
                                                        {inUseCount > 0 && activeThemeId !== t.id && (
                                                            <span className="text-[9px] font-normal opacity-70">{inUseCount}人在用</span>
                                                        )}
                                                    </button>
                                                    {/* 删除两步确认：第一下变红色「确删」，3 秒不点自动还原 */}
                                                    {pendingDelete ? (
                                                        <button
                                                            onClick={(e) => { e.stopPropagation(); setPendingDeleteThemeId(null); onRemoveTheme(t.id); }}
                                                            className="px-2 py-2 text-[10px] font-bold bg-red-500 text-white self-stretch"
                                                        >
                                                            确删
                                                        </button>
                                                    ) : (
                                                        <button
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                setPendingDeleteThemeId(t.id);
                                                                setTimeout(() => setPendingDeleteThemeId(cur => (cur === t.id ? null : cur)), 3000);
                                                            }}
                                                            aria-label={`删除气泡 ${t.name}`}
                                                            className={`pr-2.5 pl-1 py-2 text-sm leading-none opacity-45 hover:opacity-100 transition-opacity ${activeThemeId === t.id ? 'text-white' : 'text-indigo-400'}`}
                                                        >
                                                            ×
                                                        </button>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    {bubbleSearch.trim() && customThemes.every(t => !(t.name || '').toLowerCase().includes(bubbleSearch.trim().toLowerCase())) && (
                                        <div className="text-[11px] text-slate-400 px-1 py-2">没有叫「{bubbleSearch.trim()}」的气泡～</div>
                                    )}
                                </div>
                                </div>}
                            </div>
                            <div>
                                <h3 className="text-xs font-bold text-slate-400 px-1 tracking-wider uppercase mb-3">切换会话</h3>
                                <div className="space-y-3">
                                    {characters.map(c => {
                                        const unread = c.id !== activeCharacterId ? (unreadMessages[c.id] || 0) : 0;
                                        return (
                                        <div key={c.id} onClick={() => onCharSelect(c.id)} className={`flex items-center gap-4 p-3 rounded-[20px] border cursor-pointer ${c.id === activeCharacterId ? 'bg-white border-primary/30 shadow-md' : 'bg-white/50 border-transparent'}`}>
                                            <div className="relative shrink-0">
                                                <TokenImg value={c.avatar} className="w-12 h-12 rounded-2xl object-cover" />
                                                {unread > 0 && (
                                                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center shadow-[0_0_8px_rgba(244,63,94,0.6)] ring-2 ring-white" aria-label={`${unread} 条未读消息`}>{unread > 99 ? '99+' : unread}</span>
                                                )}
                                            </div>
                                            <div className="flex-1"><div className="font-bold text-sm text-slate-700">{c.name}</div><div className="text-xs text-slate-400 truncate">{c.description}</div></div>
                                        </div>
                                        );
                                    })}
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            )}
        </div>
        </>
    );
};

export default React.memo(ChatInputArea);
