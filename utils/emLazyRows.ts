/**
 * 一张还留在备份包里的表（EM 独有，[EM: restore-streaming]）。
 *
 * 恢复时大表不再整张摊在内存里：先整包核对一遍（读一片、查一片、丢一片），
 * 真正写库时再一片一片重新读出来。DB.importFullData 见到它就按批写。
 */
export class LazyRows {
    constructor(
        /** 这张表总共多少条（核对时数出来的，等于 manifest 声明的条数）。 */
        readonly length: number,
        private readonly readBatches: () => AsyncIterable<any[]>,
        /** 核对时顺手留下的少数几条（写库前的检查要看它们）。 */
        readonly kept: any[] = [],
    ) {}

    batches(): AsyncIterable<any[]> {
        return this.readBatches();
    }
}

export const isLazyRows = (value: unknown): value is LazyRows => value instanceof LazyRows;

/** 给「写库前检查」用：普通数组原样，留在包里的表给核对时留下的那几条。 */
export const rowsForCheck = (value: any): any =>
    isLazyRows(value) ? value.kept : value;

/**
 * 可以留在包里、写的时候再读的表：只经 putItems 整批写库、别处不碰内容的大表。
 * 加新表前先确认 importFullData 和 OSContext 里没有直接遍历它。
 */
export const LAZY_BACKUP_FIELDS: ReadonlySet<string> = new Set([
    'messages', 'assets', 'galleryImages', 'savedEmojis', 'customThemes', 'savedJournalStickers',
    'diaries', 'socialPosts', 'courses', 'games', 'novels', 'songs', 'xhsActivities', 'xhsStockImages',
    'worldbooks', 'storyTheaters', 'quizSessions', 'guidebookSessions', 'bankTransactions',
    'memoryNodes', 'memoryVectors', 'memoryLinks', 'topicBoxes', 'anticipations', 'eventBoxes',
    'digestReports', 'memoryBatches', 'dailySchedules', 'handbooks', 'hotNewsSnapshots',
    'vrNovels', 'vrAnnotations', 'customCreatorParts', 'worldEpisodes', 'pixelHomeAssets',
]);

/** 核对时要留下的行：异格正文（要跟异格进度对）、带语音附件的素材行（要确认音频在包里）。 */
export const keepForCheck = (field: string, row: any): boolean => {
    if (field === 'messages') {
        return row?.metadata?.source === 'story_variant' || Boolean(row?.charId?.startsWith?.('story-variant:'));
    }
    if (field === 'assets') {
        const blob = row?.data?.blob;
        return Boolean(blob) && typeof blob === 'object';
    }
    return false;
};
