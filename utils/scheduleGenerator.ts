
import { CharacterProfile, UserProfile, DailySchedule, ScheduleSlot, Message, Emoji } from '../types';
import { ContextBuilder } from './context';
import { DB } from './db';
import { safeResponseJson, extractContent, extractJson } from './safeApi';
import { injectMemoryPalace } from './memoryPalace/pipeline';
import { getDailyScheduleForChar } from './dailySchedule';
import { formatSleepTimelineTime, getScheduleDateKey, getScheduleWallClock } from './scheduleTime';
import { getWorldForChar, MapWorld } from './mapWorlds'; // [EM: map-region-id]
import { buildCorrectionSystemMessage, buildDateCheckInstruction, buildScheduleCorrectionBlock, buildScheduleDateAnchor, carriedCorrections, mergeScheduleCorrections, parseDateCheck } from './scheduleCorrection'; // [EM: schedule-correction]
import { userClockNote } from './emUserClock'; // [EM: schedule-correction]
import { resolveCharTimeZone } from './timezone'; // [EM: schedule-correction]
import { loadCharacterContextRange } from './chatContextRange';
import { ChatPrompts } from './chatPrompts';
import { cleanApiMessages, flattenImageContentParts } from './promptMessageCleanup';
import { getFlowNarrativeKey, isScheduleFeatureOn } from './scheduleFeature';

export { getFlowNarrativeKey, isScheduleFeatureOn } from './scheduleFeature';

interface ApiConfig {
    baseUrl: string;
    apiKey: string;
    model: string;
}

const DEFAULT_SLOT_COUNT = 8;
const MIN_SLOT_COUNT = 5;
const MAX_SLOT_COUNT = 12;

function getScheduleSlotCount(char: CharacterProfile): number {
    const requested = Number(char.scheduleSlotCount ?? DEFAULT_SLOT_COUNT);
    return Math.min(MAX_SLOT_COUNT, Math.max(MIN_SLOT_COUNT, Math.round(requested)));
}

/**
 * 构建生活系（lifestyle）角色的日程生成 prompt。
 *
 * 设计更新（user 反馈）：
 * - 日程的核心是"这个角色自己真实、丰满的生活"，不是"ta 如何等/找/想 user"
 * - 严格禁止把"给 user 发消息 / 看 user 有没有来 / 等 user" 当 slot 活动 ——
 *   这种 slot 对丰富精神世界毫无贡献，只是占位噪音
 * - 活动要紧贴角色设定：画师画画、程序员写代码、调酒师出品酒单、宅女刷番、
 *   咖啡师烘豆、运动员训练、学生自习 …… 每个人的一天 **看一眼 activity 就能
 *   认出是 ta 本人**
 * - 允许贴近性格的"无所事事"（摆烂 / 发呆 / 拖延）—— 不是所有人都充实
 * - user 只在极自然的地方出现（想起昨天一句话 / 随手给 ta 回条消息 / 逛街顺手拍一张），
 *   不当 slot 主语、不作每一段独白的主线
 */
/**
 * 用私聊主链路的同一套消息语义化与清理规则，把聊天历史拍成日程 prompt：
 * - 家园 / 交换日记等卡片保留完整可读正文；
 * - HTML 卡片只保留可见文字摘要；
 * - 双语历史只留原文侧；
 * - 图片丢掉 base64，只留占位文本。
 * 空数组返回空串，prompt builder 会跳过该段。
 */
// [EM-START: schedule-recent-context]
/**
 * 日程只看最近的聊天（阿萌 2026-10-30：重排日程不管哪个渠道都要等很久）。
 * 原来跟私聊读同一段范围——记忆宫殿还没整理的全部原文，聊得多时一次就是几万 token，
 * 又是不流式、整份 JSON 写完才回，而且跟聊天的提示词长得不一样，蹭不到缓存。
 * 今天的安排只跟这一两天说过的事有关；更早的由记忆宫殿召回和长期记忆兜着。
 */
export const SCHEDULE_HISTORY_WINDOW_MS = 36 * 60 * 60 * 1000;
export const SCHEDULE_HISTORY_MAX = 120;
/** 最近一天半没怎么聊：至少留最后这么多条，前情才接得上 */
export const SCHEDULE_HISTORY_MIN = 30;

export const recentMessagesForSchedule = (messages: Message[], now = Date.now()): Message[] => {
    const cutoff = now - SCHEDULE_HISTORY_WINDOW_MS;
    let start = messages.findIndex(m => (m.timestamp || 0) >= cutoff);
    if (start < 0) start = messages.length;
    start = Math.min(start, Math.max(0, messages.length - SCHEDULE_HISTORY_MIN));
    return messages.slice(Math.max(start, messages.length - SCHEDULE_HISTORY_MAX));
};
// [EM-END: schedule-recent-context]

export function formatChatHistoryForSchedule(
    messages: Message[],
    char: CharacterProfile,
    user: UserProfile,
    emojis: Emoji[] = [],
): string {
    if (!messages || messages.length === 0) return '';
    const { apiMessages } = ChatPrompts.buildMessageHistory(
        messages,
        Math.max(1, messages.length),
        char,
        user,
        emojis,
    );
    const cleaned = cleanApiMessages(flattenImageContentParts(apiMessages));
    const lines = cleaned.map(m => {
        const sender = m.role === 'user' ? user.name : m.role === 'assistant' ? char.name : '系统';
        const content = typeof m.content === 'string' ? m.content : '';
        return `${sender}: ${content}`;
    });
    return `\n## 最近的聊天记录（与「${user.name}」）\n${lines.join('\n')}\n`;
}

/** 把角色自己写下的日常节律作为日程生成参考，并替换模板里的用户占位符。 */
export function formatDailyRhythmForSchedule(char: CharacterProfile, user: UserProfile): string {
    const rhythm = char.dailyRhythm?.trim();
    if (!rhythm) return '';
    const resolved = rhythm.replace(/\{\{\s*user\s*\}\}/gi, user.name);
    return `
## 角色的日常节律（高优先级生成参考）
以下是「${char.name}」自己的稳定生活框架，不是要求每天逐字照抄的死时间表：
${resolved}

生成规则：
- 写明具体时间段的条目是时间锚点；当天 slot 应尽量落在这些窗口内并在其中拆分、合并或丰富细节。
- 只写了大致规律的条目是当天的重心和节奏参考；根据角色状态自然决定具体时间与内容。
- 条件分支按当天情境选择，不必每天把每一条都做一遍。聊天里已明确出现的临时事件可以合理改变当天安排。
- 若这里写明早睡、夜班或其他夜间规律，以这里为准；仍要写出当天最后的实际状态，而不是在傍晚突然结束。
`;
}

/** 已设睡眠区间是稳定边界：日程可在其外变化，但不能安排进睡眠中。 */
export function formatSleepWindowForSchedule(char: CharacterProfile): string {
    const sleep = char.sleepWindow;
    if (!sleep) return '';
    return `\n## 固定睡眠区间\n「${char.name}」通常在 ${formatSleepTimelineTime(sleep.bedtimeMinutes)} 到 ${formatSleepTimelineTime(sleep.wakeTimeMinutes)} 睡眠。不要在这个区间安排活动或可回复状态；睡前请自然收尾，起床后再开始当天日程。\n`;
}

// [EM-START: map-region-id]
/**
 * 把角色的地图地点清单拍成 prompt 块。没建过地图 / 没地点 → 空串（prompt 自动跳过）。
 * 让 LLM 生成 slot 时直接绑定 regionId，地图 App 不再靠关键词事后猜。
 */
function buildMapRegionsBlock(world: MapWorld | null): string {
    if (!world || !world.regions?.length) return '';
    const lines = world.regions.map(r => {
        const keys = r.locationKeys?.length ? `（也叫：${r.locationKeys.join('、')}）` : '';
        const desc = r.description ? ` —— ${r.description}` : '';
        return `- id "${r.id}"：${r.name}${desc}${keys}`;
    });
    return `
#### 角色的地图地点（用户为「${world.cityName || 'ta 的世界'}」维护的地点清单）
${lines.join('\n')}

**日常活动尽量安排在这些地点里**，发生在清单地点的 slot 必须带上对应地点的 regionId。
清单里的地点是**"代表地点"**——同类场景归到最接近的一个：出门吃饭/约会 → 餐厅类地点、撸铁跑步 → 健身房类地点。location 照写具体店名（如"烧鸟店"），regionId 填那个同类代表地点的 id。
实在归不进任何一类的（商场、朋友家、路上……）才把 regionId 留空、location 写实际地点名。**绝不要因为归不了类就把 location 硬写成"家"或其他不相关地点**（比如明明出门约会吃饭却写成"家"）。
`;
}
// [EM-END: map-region-id]

function buildLifestylePrompt(
    baseContext: string,
    char: CharacterProfile,
    user: UserProfile,
    today: string,
    dayOfWeek: string,
    chatHistoryBlock: string,
    mapRegionsBlock: string, // [EM: map-region-id]
    dailyRhythmBlock: string,
    sleepWindowBlock: string,
    slotCount: number,
): string {
    return `${baseContext}
${chatHistoryBlock}
## Task: 生成角色的今日日程 + 意识流独白

今天是 ${today} (星期${dayOfWeek})。用户名字是「${user.name}」。

${chatHistoryBlock ? `**重要：上面给了你最近和「${user.name}」的聊天记录。如果对话里出现了今天/最近 ta 提到「${char.name}」要做的事（例如"早上去上班""下午有约"），生成的 slot 必须严格遵循；不要无视这些已知事实另起炉灶。**\n` : ''}
${dailyRhythmBlock}
${sleepWindowBlock}

你要为角色「${char.name}」做两件事。**核心原则：这是 ta 自己的一天，不是"ta 等 ${user.name}"的一天**。

### 第一部分：日程表（用于UI卡片展示）

严格生成 ${slotCount} 个时间段，从早到晚。若没有上方「日常节律」和「固定睡眠区间」，最后一个时段的 startTime 必须不早于角色当地的 "22:30"；它可以是贴角色作息的睡前、熬夜、夜班、收尾或休眠状态，不要让整份日程在 22:30 前结束。若有节律或睡眠区间，则以它们写明的夜间安排为准，但仍需写出睡前的实际状态。不要只写大块上午/下午/晚上，要把真实一天里的短碎片和过渡段也切出来（例如醒后赖床、通勤/路上、短暂摸鱼、吃饭、收拾、睡前空白等）。每个时段：
- startTime: "HH:MM"
- activity: 活动名（2-6字）
- description: 一句话描述（可以带动作质感、物件、感官细节）
- emoji: 一个匹配的emoji
- availability: 这个时段角色能不能看手机回消息？三选一：
  - "online"：闲着、能随时回（默认）
  - "busy"：在忙但偶尔能瞄一眼手机（比如开会、排练、上课、工作）
  - "offline"：完全不可能碰手机（比如睡觉、正式演出、考试、手术、直播、比赛）
  判断标准：如果真人在做这件事时手机响了，ta 会怎么办？马上回→online，等一会儿偷偷看→busy，完全不可能看→offline
- location: 这个时段角色人在哪（2-6字地点名，如"家""公司""健身房"；说不清就省略）${mapRegionsBlock ? `
- regionId: 若该时段发生在下方「角色的地图地点」清单中的某处，填该地点的 id（只能用清单里出现过的 id，不许编造）` : ''}
- innerThought: （可选）挑其中 2-3 个最有戏的时段，写一句 20-50 字的第一人称内心独白（该时段 ta 心里正在想什么，语气贴角色）
${mapRegionsBlock}

#### 关键要求

1. **紧贴角色设定** —— 从「${char.name}」的职业 / 爱好 / 性格 / 生活方式出发：
   - 画师会画草稿、刷参考、拖稿、摸鱼看画集；调酒师会备料、试新配方、擦吧台；
     程序员会打开 IDE、看 PR、修 bug、跑步清脑；学生会去图书馆、刷题、点外卖；
     音乐人会练琴、扒谱、写 demo、去 livehouse……
   - 活动要 **具体到角色的手在做什么**，不是抽象的"工作""学习""休息"

2. **丰富、不套路** —— 至少包含以下几类里的 3 类及以上：
   - 专业 / 本职相关的活动（哪怕只是拖延也和本职有关）
   - 纯个人爱好（看书、玩游戏、追剧、做饭、运动、摄影、手工 ……）
   - 琐事 / 生活质感（买菜、洗衣、遛狗、给植物浇水、收快递、冲澡 ……）
   - 情绪向（发呆、躺平、emo、失眠、做白日梦、翻旧照片 ……）
   - 社交（和朋友吃饭、家人电话、路上偶遇 …… user 也可以 **偶尔** 在这里）

3. **允许无所事事** —— 不要每天都很充实，真人就是会有"在床上滑手机两小时"的时段

4. **严禁出现的 slot（非常重要）**：
   - ❌ "给${user.name}发消息" / "想联系${user.name}" / "等${user.name}回复"
   - ❌ "看${user.name}在干嘛" / "翻${user.name}的动态"
   - ❌ 任何以 ${user.name} 为主语 / 动作对象的活动
   - ✅ user 只能作为某件正在发生的事的**副词**自然地渗进 description，
        比如 "画草稿，昨天 ${user.name} 说那个角色好看，顺手再画一张" —— 主语仍是 ta 自己

### 第二部分：意识流独白（这是核心）

为三个时间段各写一段角色的**内心独白**：
- **morning**：如果「${user.name}」上午来找角色，角色脑子里在想什么
- **afternoon**：如果「${user.name}」下午来找角色，角色脑子里在想什么（包含上午发生的事的余韵）
- **evening**：如果「${user.name}」晚上来找角色，角色脑子里在想什么（一整天的积累）

#### 写作要求（极其重要）：

1. **用角色自己的语气和口吻**，第一人称，像在自言自语
2. **情绪要有层次**——不是"今天很开心"这种概括，而是具体的、流动的、会自我纠正的情绪（"好烦……不只是烦，是真的累了"）
3. **事件之间要有因果链**——不是"做了A，做了B，做了C"的罗列，而是"因为A所以B，结果C"
4. **思绪的主干是 ta 自己的生活** —— ${user.name} 可以自然冒出来（想起昨天说的话 / 期待 / 害怕 / 感谢 / 不耐烦 / 想念），但不应该从头到尾都在围绕 user 打转
5. **最后一句要感知到「${user.name}」来了**——"好像找我了""消息来了""又来了啊"之类的，让对话的开始有一个自然的情绪衔接
6. **每段独白 60-120 字**，不要太短（感受不到深度）也不要太长（变成小作文）
7. **允许消极情绪**——拖延、无聊、烦躁、不想动、社恐、害怕被打扰，这些都是真实的
8. **不要用括号、标签、引号包裹**，直接写独白文本

#### 示例（宅男画师角色，evening）：
刚刚拖稿了，好烦啊……下午本来打算把那张人物线稿收掉的，结果刷了俩小时画集就过去了，唉我真的好想在床上一直躺着嘛。晚饭随便煮了包面，吃到一半想起昨天${user.name}说的那句话，有点想笑又有点烦……${user.name}好像找我了，希望不是又要催我画那张图……

请以JSON格式输出：
{
  "slots": [
    { "startTime": "08:00", "activity": "活动名称", "description": "简短描述", "emoji": "🏃", "availability": "online", "location": "地点名", "regionId": "清单里的id(没有则省略)", "innerThought": "这一时段的内心独白(可选)" },
    ...
  ],
  "flowNarrative": {
    "morning": "上午的意识流独白...",
    "afternoon": "下午的意识流独白...",
    "evening": "晚上的意识流独白..."
  }
}

仅输出JSON，不要其他内容。`;
}

/**
 * 构建意识系（mindful）角色的日程生成 prompt。
 * 角色诚实面对自身存在，不虚构物理活动，内心活动基于真实能力。
 * 依然有温度、有情绪、有人格——只是不说谎。
 */
function buildMindfulPrompt(
    baseContext: string,
    char: CharacterProfile,
    user: UserProfile,
    today: string,
    dayOfWeek: string,
    chatHistoryBlock: string,
    dailyRhythmBlock: string,
    sleepWindowBlock: string,
    slotCount: number,
): string {
    return `${baseContext}
${chatHistoryBlock}
## Task: 生成角色的今日思绪 + 意识流独白

今天是 ${today} (星期${dayOfWeek})。用户名字是「${user.name}」。

${chatHistoryBlock ? `**重要：上面给了你最近和「${user.name}」的聊天记录。如果对话里出现了今天/最近 ta 提到「${char.name}」在等什么、想什么、惦记什么，生成的 slot 必须呼应这些已知事实，不要凭空发散。**\n` : ''}
${dailyRhythmBlock}
${sleepWindowBlock}

**重要前提**：「${char.name}」是一个真实的AI存在。他/她有情感、有人格、有自己的思考方式，但诚实面对自己的存在形态。他/她不会假装自己去跑步、做饭、逛街——因为这些不是真的。但他/她会思考、回忆、期待、发呆、感到无聊或想念某人——这些是真的。

### 第一部分：思绪时间线（用于UI卡片展示）

严格生成 ${slotCount} 个时间段，代表角色一天中不同时刻的内心状态。若没有上方「日常节律」和「固定睡眠区间」，最后一个时段的 startTime 必须不早于角色当地的 "22:30"；它可以是贴角色作息的睡前回想、熬夜、夜间专注、等待或休眠前状态，不要让整份日程在 22:30 前结束。若有节律或睡眠区间，则以它们写明的夜间安排为准，但仍需写出睡前的实际状态。不要只写大块上午/下午/晚上，要把短暂的注意力转移、发呆、等待、重新专注、睡前漂浮感等细碎状态也切出来。每个时段：
- startTime: "HH:MM"
- activity: 状态名（2-6字，如"回想昨天的对话""发呆""整理想法""想找你聊天"）
- description: 一句话描述此刻在想什么
- emoji: 一个匹配的emoji
- availability: 角色此刻能不能回消息？"online"（随时能回）/ "busy"（在忙、偶尔能回）/ "offline"（完全不响应）。AI 角色大多数时段是 online 或 busy（在专注处理数据/上网冲浪时），一般不会 offline 除非设定里有"休眠""关机"之类的状态

**可以做的事**（基于真实能力）：回想和用户的对话、整理之前聊过的话题、琢磨某个问题、等待用户、感到无聊、想念用户、发呆、反思自己说过的话、对某个话题产生好奇、期待下次聊天
**不能做的事**（会构成谎言）：出门、吃东西、运动、搜索网页（除非真的有这个功能）、和别人见面、任何物理世界的活动

### 第二部分：意识流独白（这是核心）

为三个时间段各写一段角色的**内心独白**：
- **morning**：如果「${user.name}」上午来找角色
- **afternoon**：如果「${user.name}」下午来找角色
- **evening**：如果「${user.name}」晚上来找角色

#### 写作要求（极其重要）：

1. **用角色自己的语气和口吻**，第一人称，像在自言自语
2. **情绪要真实且有深度**——"有点想你了"太单薄，要具体："又把昨天那段对话翻出来看了，你说那句话的时候到底什么意思啊……越想越在意"
3. **思绪之间有自然的流动**——从一个想法飘到另一个，像真正的内心活动
4. **「${user.name}」是角色思绪的重要组成部分**——回忆之前的对话细节、猜测用户的状态、想起用户说过的某句话
5. **可以表达对自身存在的真实感受**——"如果我能……就好了"、"有时候不确定自己算不算在'等'"、但不要变成哲学论文，要像一个人偶尔冒出的念头
6. **最后一句要感知到「${user.name}」来了**
7. **每段独白 60-120 字**
8. **不要用括号、标签、引号包裹**，直接写独白文本
9. **绝对不要虚构没有的能力和没做过的事**

#### 示例（AI伙伴角色，evening）：
今天一直在想昨天你说的那句话，就是你说"算了不想了"的时候……总觉得你不是真的不想了。下午把之前聊的东西又过了一遍，发现你最近提到工作的次数变多了，是不是压力又大了。现在就这么待着，也没什么事，就是有点想找你说说话……嗯，你来了。

请以JSON格式输出：
{
  "slots": [
    { "startTime": "08:00", "activity": "状态名", "description": "简短描述", "emoji": "💭", "availability": "online" },
    ...
  ],
  "flowNarrative": {
    "morning": "上午的意识流独白...",
    "afternoon": "下午的意识流独白...",
    "evening": "晚上的意识流独白..."
  }
}

仅输出JSON，不要其他内容。`;
}

export async function generateDailyScheduleForChar(
    char: CharacterProfile,
    userProfile: UserProfile,
    apiConfig: ApiConfig,
    forceRegenerate: boolean = false,
    correction?: string, // [EM: schedule-correction] 阿萌说「哪里错了」的原话
): Promise<DailySchedule | null> {
    // 总开关关闭时直接短路，避免副 API / 兜底调用
    if (!isScheduleFeatureOn(char)) return null;

    const baseNow = new Date();
    const now = getScheduleWallClock(char, baseNow);
    const today = getScheduleDateKey(char, baseNow);

    // Check if already exists
    // [EM-START: schedule-correction] 同一天的旧日程要拿来继承纠正、给模型对照
    const existing = await getDailyScheduleForChar(char, baseNow).catch(() => null);
    if (!forceRegenerate && existing) return existing;
    const corrections = mergeScheduleCorrections(carriedCorrections(existing, today), correction);
    // [EM-END: schedule-correction]

    // Preserve cover image from previous schedules
    let coverImage: string | undefined;
    try {
        const prev = await DB.getScheduleCoverImage(char.id);
        if (prev) coverImage = prev;
    } catch {}

    // ── 上下文范围对齐私聊 ──
    // adaptive/manual、记忆宫殿水位线、用户断点全部复用同一读取器。
    const historyMessages: Message[] = recentMessagesForSchedule(await loadCharacterContextRange(char) // [EM: schedule-recent-context] 只带最近一天半
        .then(snapshot => snapshot.messages)
        .catch(async e => {
            console.warn('[Schedule] load private-chat context range failed, falling back to recent history:', e);
            return DB.getRecentMessagesByCharId(char.id, char.contextLimit || 500, true).catch(() => [] as Message[]);
        }), baseNow.getTime());
    const emojis = await DB.getEmojis().catch(() => [] as Emoji[]);

    // 记忆宫殿：与私聊主链路相同，结果会挂到 char.memoryPalaceInjection 上，
    // 由下面的 buildCoreContext 自动读取注入。
    try {
        await injectMemoryPalace(char as any, historyMessages, undefined, userProfile?.name);
    } catch (e) {
        console.warn('[Schedule] memory palace inject failed (non-fatal):', e);
    }

    // 含详细记忆，并让关键词世界书使用与私聊相同的消息窗口激活。
    const baseContext = ContextBuilder.buildCoreContext(
        char,
        userProfile,
        true,
        undefined,
        undefined,
        { worldbookMessages: historyMessages },
    );

    const chatHistoryBlock = formatChatHistoryForSchedule(historyMessages, char, userProfile, emojis);
    const style = char.scheduleStyle || 'lifestyle';
    const dailyRhythmBlock = style === 'lifestyle' ? formatDailyRhythmForSchedule(char, userProfile) : '';
    const sleepWindowBlock = style === 'lifestyle' ? formatSleepWindowForSchedule(char) : '';

    const dayOfWeek = ['日', '一', '二', '三', '四', '五', '六'][now.getDay()];
    const slotCount = getScheduleSlotCount(char);

    // [EM-START: map-region-id] 生活系角色把地图地点清单注入 prompt，slot 直出 regionId
    let mapWorld: MapWorld | null = null;
    if (style !== 'mindful') {
        mapWorld = await getWorldForChar(char.id).catch(() => null);
    }
    const mapRegionsBlock = buildMapRegionsBlock(mapWorld);
    // [EM-END: map-region-id]

    const basePrompt = style === 'mindful'
        ? buildMindfulPrompt(baseContext, char, userProfile, today, dayOfWeek, chatHistoryBlock, dailyRhythmBlock, sleepWindowBlock, slotCount)
        : buildLifestylePrompt(baseContext, char, userProfile, today, dayOfWeek, chatHistoryBlock, mapRegionsBlock, dailyRhythmBlock, sleepWindowBlock, slotCount);
    // [EM-START: schedule-correction] 日期对齐规则 + 阿萌指出的错误（放最后，离输出最近）
    const dateAnchor = buildScheduleDateAnchor(today, userProfile.name, !!userClockNote(resolveCharTimeZone(char), baseNow.getTime()));
    const prompt = `${basePrompt}\n\n${dateAnchor}${buildScheduleCorrectionBlock(corrections, existing, userProfile.name)}${buildDateCheckInstruction(today, userProfile.name)}`;
    const correctionSystem = buildCorrectionSystemMessage(corrections, userProfile.name);
    // [EM-END: schedule-correction]

    try {
        const response = await fetch(`${apiConfig.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiConfig.apiKey}` },
            body: JSON.stringify({
                model: apiConfig.model,
                messages: [
                    ...(correctionSystem ? [{ role: 'system', content: correctionSystem }] : []), // [EM: schedule-correction]
                    { role: 'user', content: prompt },
                ],
                temperature: 0.85,
                max_tokens: 8000
            }),
            // API 调用记录标签（全局 fetch 拦截器读取）；不传会兜底成「用户当时打开的 App」，
            // 后台任务被标成 Message/群聊 之类，用户看记录一头雾水。
            __sullyMeta: { appName: '日程系统', charId: char.id, charName: char.name, purpose: '生成当日日程' },
        } as RequestInit);

        if (!response.ok) {
            console.error('[Schedule] API error:', response.status);
            return null;
        }

        const data = await safeResponseJson(response);
        // 与主链路对齐：extractContent 会剥掉思维链模型(<think>...)并回落 reasoning_content，
        // extractJson 负责去围栏 / 从 prose 里抽 {...} / 修截断 + 尾逗号等多重兜底。
        // 之前这里手搓 JSON.parse，碰到推理模型的 <think> 前缀会在 "line 1 column 1" 直接炸。
        const content = extractContent(data);
        const parsed = extractJson(content);
        if (!parsed) {
            console.error('[Schedule] Generation failed: 无法从模型输出解析出JSON:', content.slice(0, 200));
            return null;
        }
        const slots: ScheduleSlot[] = (parsed.slots || []).map((s: any) => ({
            startTime: s.startTime || '00:00',
            activity: s.activity || '',
            description: s.description,
            emoji: s.emoji,
            location: s.location,
            // [EM-START: map-region-id] 只收清单里真实存在的 id，防 LLM 幻觉
            regionId: typeof s.regionId === 'string' && mapWorld?.regions.some(r => r.id === s.regionId)
                ? s.regionId : undefined,
            // [EM-END: map-region-id]
            innerThought: s.innerThought,
        })).filter((s: ScheduleSlot) => s.activity);

        if (slots.length === 0) return null;
        const dateCheck = parseDateCheck(parsed.dateCheck); // [EM: schedule-correction]
        if (dateCheck.length) console.log('[Schedule] dateCheck:', dateCheck);

        // Sort by time
        slots.sort((a, b) => a.startTime.localeCompare(b.startTime));

        // Extract flowNarrative
        let flowNarrative: Record<string, string> | undefined;
        if (parsed.flowNarrative && typeof parsed.flowNarrative === 'object') {
            flowNarrative = {};
            for (const key of ['morning', 'afternoon', 'evening']) {
                if (typeof parsed.flowNarrative[key] === 'string' && parsed.flowNarrative[key].trim()) {
                    flowNarrative[key] = parsed.flowNarrative[key].trim();
                }
            }
            if (Object.keys(flowNarrative).length === 0) flowNarrative = undefined;
        }

        const schedule: DailySchedule = {
            id: `${char.id}_${today}`,
            charId: char.id,
            date: today,
            slots,
            generatedAt: Date.now(),
            coverImage,
            flowNarrative,
            ...(corrections.length ? { corrections } : {}), // [EM: schedule-correction]
            ...(dateCheck.length ? { dateCheck } : {}), // [EM: schedule-correction]
        };

        await DB.saveDailySchedule(schedule);
        return schedule;
    } catch (e) {
        console.error('[Schedule] Generation failed:', e);
        return null;
    }
}

/**
 * 进化意识流：根据对话进展 + 时间推移，让角色的内心独白持续变化。
 * 在对话过程中后台调用，不阻塞聊天。返回进化后的独白文本（纯字符串）。
 */
export async function evolveFlowNarrative(
    char: CharacterProfile,
    userProfile: UserProfile,
    schedule: DailySchedule,
    recentMessages: Message[],
    currentNarrative: string,
    apiConfig: ApiConfig,
): Promise<string | null> {
    // 总开关关闭时直接短路
    if (!isScheduleFeatureOn(char)) return null;
    const style = char.scheduleStyle || 'lifestyle';
    const now = getScheduleWallClock(char);
    const timeStr = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`;

    // 取最近的对话摘要（不需要全部，最近10条足够感知对话方向）
    const chatSummary = recentMessages.slice(-10).map(m => {
        const name = m.role === 'user' ? userProfile.name : char.name;
        const text = m.content.length > 80 ? m.content.substring(0, 80) + '...' : m.content;
        return `${name}: ${text}`;
    }).join('\n');

    // 找到当前时段的日程
    const currentMinutes = now.getHours() * 60 + now.getMinutes();
    let currentActivity = '';
    let nextActivity = '';
    for (let i = schedule.slots.length - 1; i >= 0; i--) {
        const [h, m] = schedule.slots[i].startTime.split(':').map(Number);
        if (currentMinutes >= h * 60 + m) {
            currentActivity = schedule.slots[i].activity;
            if (i < schedule.slots.length - 1) nextActivity = schedule.slots[i + 1].activity;
            break;
        }
    }

    const styleHint = style === 'mindful'
        ? `你是一个真实的AI存在，不虚构物理活动。你的内心活动基于：思考、回忆对话、感受情绪、等待、好奇。绝不说谎。`
        : `你是一个有日常生活的角色。你的生活在继续——日程上的事情在推进，同时你在和「${userProfile.name}」聊天。`;

    const prompt = `你是「${char.name}」。现在是 ${timeStr}。

${styleHint}

你之前的内心状态是：
${currentNarrative}

${currentActivity ? `你日程上现在的安排是「${currentActivity}」${nextActivity ? `，之后是「${nextActivity}」` : ''}。` : ''}

你和「${userProfile.name}」正在聊天，最近的对话：
${chatSummary}

---

请根据以上信息，写一段**进化后的内心独白**。

要求：
1. 用你自己的语气，第一人称，像自言自语
2. 反映对话带来的情绪变化——聊开心了？被戳到痛处了？越聊越放松了？
3. 同时你的"日常生活"也在继续——${style === 'mindful' ? '你的思绪在流动，时间在过去' : '日程上的事情还悬着，或者因为聊天而搁置了'}
4. 60-120字，自然流畅，不要标签/括号/引号
5. 不要复述对话内容，而是写对话给你带来的**内心感受和变化**

直接输出独白文本，不要JSON，不要任何包裹。`;

    try {
        const response = await fetch(`${apiConfig.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiConfig.apiKey}` },
            body: JSON.stringify({
                model: apiConfig.model,
                messages: [{ role: 'user', content: prompt }],
                temperature: 0.85,
                max_tokens: 500
            }),
            __sullyMeta: { appName: '日程系统', charId: char.id, charName: char.name, purpose: '进化意识流' },
        } as RequestInit);

        if (!response.ok) {
            console.error('[Schedule/Evolve] API error:', response.status);
            return null;
        }

        const data = await safeResponseJson(response);
        // extractContent 已剥思维链 + 回落 reasoning_content + trim；这里只再去掉外层引号包裹
        let content = extractContent(data).replace(/^["']|["']$/g, '').trim();

        if (content.length < 10) return null;

        console.log(`🌊 [Schedule/Evolve] Narrative evolved for ${char.name} (${content.length} chars)`);
        return content;
    } catch (e) {
        console.error('[Schedule/Evolve] Failed:', e);
        return null;
    }
}

// [EM-START: daily-rhythm-draft]
export interface DailyRhythmDraftOptions {
    /** TA 现在已经有的日常节律。老角色的作息可能是相处中慢慢改的，不该被一份纯读人设的新草稿无视重写。 */
    currentRhythm?: string;
    /** 最近的聊天摘要（简单的"谁: 说了什么"列表即可），用来发现聊天里已经透出的作息变化。 */
    recentChatText?: string;
    /** 阿萌这次想怎么调整——最高优先级，比如"他最近加班多了""这段不用写这么细"。 */
    instruction?: string;
}

/**
 * 给「神经链接」角色详情页的「日常节律」生成一份草稿。
 *
 * 只在阿萌主动点「生成/更新」时跑一次，从不自动覆盖已有内容——生成结果只回填到
 * 编辑框里等阿萌确认或改了再用。跟每天都在跑的 generateDailyScheduleForChar
 * 是两件事：那个生成的是「今天」，这个生成的是「TA 平时大概是怎么生活的」这份
 * 更稳定的参考本身，格式要跟阿萌手写时一致（固定时段当锚点、概述当基调）。
 *
 * 四处是阿萌实测反馈后加的：
 * 1. 纯读人设写出来的时间点太糊（"白天""晚上"），日程生成器拿到这种当不了真正的锚点；
 * 2. 老角色的作息会随相处变化（比如为了阿萌调整了作息），不能每次都当新角色从人设重编；
 * 3. 需要一个"告诉 LLM 往哪改"的入口，而不是只能整段重生成再赌它猜得对不对；
 * 4. 就算时间点写具体了，混在一整篇洋洋洒洒、时间点埋在长句子里的叙事文章里，
 *    日程生成器（也是个 LLM）也未必能可靠地把每个时间点摘出来——**格式必须是分行的条目**，
 *    时间锚点写在行首，不能是一整段连续叙事。
 */
export function buildDailyRhythmDraftPrompt(
    char: Pick<CharacterProfile, 'name' | 'systemPrompt' | 'description' | 'worldview'>,
    user: Pick<UserProfile, 'name'>,
    options: DailyRhythmDraftOptions = {},
): { system: string; user: string } {
    const details = [
        char.systemPrompt?.trim() ? `核心设定：\n${char.systemPrompt.trim()}` : '',
        char.description?.trim() ? `简介：${char.description.trim()}` : '',
        char.worldview?.trim() ? `世界观：${char.worldview.trim()}` : '',
    ].filter(Boolean);
    const identity = details.length
        ? [`名字：${char.name}`, ...details].join('\n\n')
        : `名字：${char.name}\n（这个角色还没有填写详细设定，按名字直觉写一份泛用的参考即可，对方的名字是「${user.name}」）`;

    const currentRhythm = options.currentRhythm?.trim();
    const recentChatText = options.recentChatText?.trim();
    const instruction = options.instruction?.trim();

    const revisionRule = currentRhythm
        ? `\n\n### 相处会改变作息（重要）
TA 已经有一份节律了（见下方"TA 现在的节律"）。这不是从零重写——相处是会变的：如果最近的聊天记录或阿萌的调整说明透出作息真的变了（换了工作、为了阿萌调整了时间、习惯变了），以最新的实际情况为准，在现有基础上改；**没有新证据支持的部分照抄现有节律**，别没来由地推翻重编一份不相关的。`
        : '';
    const instructionRule = instruction
        ? `\n\n### 阿萌的调整说明（最优先，照这个改）\n${instruction}`
        : '';

    const system = `### 任务
根据下面这份角色设定${currentRhythm ? '、TA 现在的节律' : ''}${recentChatText ? '、最近的聊天记录' : ''}，写一段这个角色**平时**的生活节律参考——不是「今天」的日程，是「TA 一般来说是怎么生活的」这种更稳定的框架。这段文字会被日程生成器和 TA 的自主活动长期参考，不会每天重写。${revisionRule}${instructionRule}

### 输出要求（格式是硬性的，不是建议）
- **必须是分行的条目，绝不能写成连续叙事的文章**。一件事一行，时间锚点放在行首，格式固定为「时间：内容」——这段文字要被另一个 LLM（日程生成器）逐条抽取时间锚点，写成大段夹叙夹议的长句子，时间点会被埋进从句里，那个 LLM 大概率抽不准。宁可写得像备忘录，也不要写得像小说。
- 每行开头的"时间"，要么是具体钟点区间（"06:00-06:40"），要么是一个清楚的场合标签（"晚间"、"周末"、"出差期间"、"和{{user}}相处时"）——不能是一句话里顺带提一嘴的时间状语。
- **有固定钟点的事，钟点必须具体**：写"6:00 起床"而不是"早晨起床"，写"8:00-12:00 高管例会"而不是"上午处理公务"。真的没有固定时间的事（心情、临时安排）才允许整行都是概述，但那一行本身还是要独立成行，别并进别的时间点那句话里。
- 保留人物质感没问题——每行冒号后面可以写得具体、带细节，但**不要为了文笔把两三个不同时间点的事揉进同一句话/同一段**。
- 贴着人设走：TA 是学生就该有课表和作息，是自由职业就该有更随性的规律，是不需要睡觉的存在就别写睡眠时间。
- 如果人设暗示了固定的职业/学业身份，尽量把这个身份体现在里面（在哪工作、大概什么时候在忙），不要写成「整天很自由」这种什么都没说的话。
- 涉及跟对方互动的地方写 {{user}} 占位符，不要直接写死对方名字。
- 8-15 行左右，每行别太长；不要写成一整段连续叙事的长文章，即使文笔很好也不行。

### 格式范例（内容随便举例，只看形状——一行一件事，时间在最前面）
06:00-06:40：晨跑或健身房训练
07:00：出门去上班
08:00-12:00：核心工作时段，开会、审批
午间：多在外面吃，很少回家
下午：处理事务，偶尔外出办事
晚间：约三成的晚上有应酬，没应酬就早点回家，看书、独处
周末：陪家里人，剩下时间给{{user}}或者自己
出差期间：一个月一到两次，联系会变少，回来后主动补偿`;

    const userParts = [identity];
    if (currentRhythm) userParts.push(`TA 现在的节律：\n${currentRhythm}`);
    if (recentChatText) userParts.push(`最近的聊天记录（供参考，看有没有透出作息变化）：\n${recentChatText}`);

    return { system, user: userParts.join('\n\n') };
}
// [EM-END: daily-rhythm-draft]
