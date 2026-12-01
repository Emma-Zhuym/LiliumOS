/**
 * 每天给自己的库留一份（2026-12-01，B3-5）。
 *
 * 心思账、亲友、约定、攒着的话、信箱都只在 mini 的 agent.db 里，手机备份不带。这里每天写一份
 * `<dataDir>/backups/agent-YYYY-MM-DD.db`，留最近 7 份。VACUUM INTO 出来的是完整的单个文件
 * （不用管 WAL）。只防库坏、误删、迁移出错；跟 mini 同一块硬盘，硬盘坏了救不了。
 *
 * 恢复：停服务 → 用备份替换 agent.db，并删掉旁边的 agent.db-wal / agent.db-shm → 启动。
 */

import { chmodSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';

export const DB_BACKUP_KEEP = 7;
const RETRY_MS = 60 * 60_000;
const NAME_RE = /^agent-\d{4}-\d{2}-\d{2}\.db$/;

export const dbBackupDir = config => join(config.dataDir, 'backups');

const dayKey = (now, timeZone) => new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
}).format(now);

/** 今天的那份还没有就写一份；返回新文件路径，已经有了返回 null。 */
export const backupDatabase = (db, config, { now = new Date(), timeZone = 'America/Chicago' } = {}) => {
    const dir = dbBackupDir(config);
    const target = join(dir, `agent-${dayKey(now, timeZone)}.db`);
    if (existsSync(target)) return null;
    // 库里有设备令牌哈希和聊天快照：目录和文件都只给自己读
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    chmodSync(dir, 0o700);
    const partial = `${target}.partial`;
    rmSync(partial, { force: true });
    try {
        db.prepare('VACUUM INTO ?').run(partial);
        chmodSync(partial, 0o600);
        renameSync(partial, target);
    } catch (error) {
        rmSync(partial, { force: true });
        throw error;
    }
    const files = readdirSync(dir).filter(name => NAME_RE.test(name)).sort();
    for (const name of files.slice(0, -DB_BACKUP_KEEP)) rmSync(join(dir, name), { force: true });
    return target;
};

/** 巡逻里每一下都问一句；失败只记日志、隔一小时再试，不连累别的任务。 */
export const createDbBackup = (db, config, { timeZone = () => 'America/Chicago', log = console } = {}) => {
    let retryAfter = 0;
    return (now = new Date()) => {
        if (now.getTime() < retryAfter) return null;
        try {
            return backupDatabase(db, config, { now, timeZone: timeZone() });
        } catch (error) {
            retryAfter = now.getTime() + RETRY_MS;
            log.error(`[agent] 备份自己的库失败，一小时后再试：${error?.message || error}`);
            return null;
        }
    };
};
