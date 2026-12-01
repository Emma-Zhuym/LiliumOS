/**
 * 本机存储明细：一个 App 一行（EM 独有，做法参考上游 12a104f0）。
 *
 * 新加表 / 新开库 / 往 assets 表里放大东西时在这里补一行；漏了也不会从总量里消失，
 * 只是掉进「其他」，storageStats.test.ts 会把主库里漏登记的表点出来。
 */

/** 类别 → 显示名。名字跟桌面图标一致。 */
export const STORAGE_CATEGORY_LABELS = {
    media: '图片与媒体文件',
    models: '角色模型',
    ttsCache: '角色语音缓存',
    chat: 'Message（聊天）',
    groupChat: '群聊',
    characters: '神经链接（角色资料）',
    memory: '记忆宫殿',
    worldbook: '世界书',
    emoji: '表情包',
    gallery: '相册',
    favorites: '收藏夹',
    date: '见面与番外',
    deepTalk: '烛下',
    tietie: '贴贴',
    moments: '朋友圈',
    health: '健康',
    finance: '存钱罐',
    shopping: '投喂站',
    kitchen: '小厨房',
    map: '地图与日程',
    schedule: '时光契约',
    journal: '交换日记与手账',
    social: 'Spark',
    xhs: '小红书',
    music: '音乐与写歌',
    vrWorld: '彼方',
    room: '小小窝',
    worldHome: '家园',
    games: 'TRPG、小说、自习室等',
    hotNews: '热点',
    activeMsg: '主动消息',
    apiLog: 'API 调用记录',
    appearance: '外观与系统素材',
    other: '其他',
} as const;

export type StorageCategoryKey = keyof typeof STORAGE_CATEGORY_LABELS;

export const STORE_CATEGORY: Record<string, StorageCategoryKey> = {
    messages: 'chat', scheduled_messages: 'chat',
    groups: 'groupChat',
    characters: 'characters', character_groups: 'characters', cc_custom_parts: 'characters', user_profile: 'characters', life_records: 'characters', med_plans: 'characters', life_record_settings: 'characters',
    worldbooks: 'worldbook',
    emojis: 'emoji', emoji_categories: 'emoji',
    gallery: 'gallery',
    themes: 'appearance', assets: 'appearance',
    blob_assets: 'media',
    memory_nodes: 'memory', memory_vectors: 'memory', memory_links: 'memory', memory_batches: 'memory', topic_boxes: 'memory',
    anticipations: 'memory', event_boxes: 'memory', room_plates: 'memory', digest_reports: 'memory',
    story_theaters: 'date', story_theater_presets: 'date', story_theater_masks: 'date', story_variants: 'date',
    diaries: 'journal', journal_stickers: 'journal', handbook: 'journal', trackers: 'journal', tracker_entries: 'journal',
    tasks: 'schedule', anniversaries: 'schedule', agenda: 'schedule',
    daily_schedule: 'map',
    social_posts: 'social',
    bank_transactions: 'finance', bank_data: 'finance',
    xhs_stock: 'xhs', xhs_activities: 'xhs', xhs_owned_posts: 'xhs',
    songs: 'music',
    vr_novels: 'vrWorld', vr_annotations: 'vrWorld', vr_music: 'vrWorld', vr_guestbook: 'vrWorld', vr_scripts: 'vrWorld',
    vr_plays: 'vrWorld', vr_presets: 'vrWorld', vr_letters: 'vrWorld', vr_settings: 'vrWorld',
    room_todos: 'room', room_notes: 'room', pixel_home_assets: 'room', pixel_home_layouts: 'room',
    worlds: 'worldHome', world_episodes: 'worldHome',
    courses: 'games', games: 'games', novels: 'games', quizzes: 'games', guidebook: 'games', life_sim: 'games',
    hotnews_snapshots: 'hotNews',
    api_call_log: 'apiLog',
};

/** 独立的库整库算一行（里面的表名各自起的，按表名判会记错）。 */
export const DATABASE_CATEGORY: Record<string, StorageCategoryKey> = {
    ActiveMsg: 'activeMsg',
    ActiveMsgSwTrace: 'activeMsg',
    LiliumOS_DeepTalk: 'deepTalk',
    LiliumOS_Tietie: 'tietie',
    LiliumOS_Moments: 'moments',
    LiliumOS_MeetExtra: 'date',
    LiliumOS_Kitchen: 'kitchen',
    SullyEM_Finance: 'finance',
    SullyEM_Health: 'health',
    SullyEM_Shopping: 'shopping',
    SullyEM_Map: 'map',
};

/** assets 表什么都装，按 key 前缀分给各自的 App；没列的算「外观与系统素材」。 */
const ASSET_PREFIX: [string, StorageCategoryKey][] = [
    ['tts_', 'ttsCache'],
    ['voice_msg_', 'chat'],
    ['voice_favorite', 'favorites'], ['content_favorite', 'favorites'],
    ['mmmusic_', 'music'], ['acestep_', 'music'],
    ['spark_', 'social'],
    ['pixel_', 'room'], ['room_', 'room'],
    ['mp_hwm', 'memory'],
];

export function categoryOfAssetKey(key: unknown): StorageCategoryKey {
    const id = String(key ?? '');
    return ASSET_PREFIX.find(([prefix]) => id.startsWith(prefix))?.[1] ?? 'appearance';
}

export function categoryOfStore(storeName: string): StorageCategoryKey {
    return STORE_CATEGORY[storeName] ?? 'other';
}
