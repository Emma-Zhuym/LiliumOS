import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { getSetting, openDb, setSetting } from './db.mjs';
import { DB_BACKUP_KEEP, backupDatabase, createDbBackup, dbBackupDir } from './dbBackup.mjs';

const withDb = fn => {
    const dataDir = mkdtempSync(join(tmpdir(), 'db-backup-'));
    const config = { dataDir };
    const db = openDb(join(dataDir, 'agent.db'));
    try { fn(db, config); } finally { db.close(); rmSync(dataDir, { recursive: true, force: true }); }
};

test('一天一份，打得开、数据在、只给自己读', () => withDb((db, config) => {
    setSetting(db, 'timezone', 'America/New_York');
    const now = new Date('2026-12-01T18:00:00Z');
    const path = backupDatabase(db, config, { now });
    assert.match(path, /agent-2026-12-01\.db$/);
    assert.equal(backupDatabase(db, config, { now }), null);
    assert.equal(statSync(path).mode & 0o777, 0o600);
    assert.equal(statSync(dbBackupDir(config)).mode & 0o777, 0o700);
    const copy = openDb(path);
    assert.equal(getSetting(copy, 'timezone'), 'America/New_York');
    copy.close();
}));

test('只留最近几份', () => withDb((db, config) => {
    for (let day = 1; day <= 10; day += 1) backupDatabase(db, config, { now: new Date(Date.UTC(2026, 11, day, 18)) });
    const files = readdirSync(dbBackupDir(config)).sort();
    assert.equal(files.length, DB_BACKUP_KEEP);
    assert.equal(files[0], 'agent-2026-12-04.db');
    assert.equal(files.at(-1), 'agent-2026-12-10.db');
}));

test('失败不抛，一小时内不再试', () => {
    let calls = 0;
    const dataDir = mkdtempSync(join(tmpdir(), 'db-backup-'));
    try {
        const run = createDbBackup({ prepare: () => { calls += 1; throw new Error('disk full'); } }, { dataDir }, { log: { error() {} } });
        const now = new Date('2026-12-01T18:00:00Z');
        assert.equal(run(now), null);
        assert.equal(run(new Date(now.getTime() + 60_000)), null);
        assert.equal(calls, 1);
        run(new Date(now.getTime() + 61 * 60_000));
        assert.equal(calls, 2);
    } finally { rmSync(dataDir, { recursive: true, force: true }); }
});
