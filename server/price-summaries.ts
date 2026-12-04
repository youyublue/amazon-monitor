import type { DatabaseSync } from 'node:sqlite';

// The original observation keeps the full evidence. The dashboard uses a smaller row
// with the same values for price, promotion, availability and rating selection.
export function preparePriceSummaries(db: DatabaseSync) {
  // Older observations can still use the separate offer lines to calculate a discount.
  const summary = (row: string) => `CASE
    WHEN NOT json_valid(${row}.payload) THEN ${row}.payload
    WHEN json_type(${row}.payload, '$.raw')='object' THEN
      json_set(json_remove(${row}.payload, '$.evidence.ocr'), '$.raw', json_object(
        'couponTexts', json_extract(${row}.payload, '$.raw.couponTexts'),
        'codeTexts', json_extract(${row}.payload, '$.raw.codeTexts'),
        'checkoutTexts', json_extract(${row}.payload, '$.raw.checkoutTexts')))
    ELSE json_remove(${row}.payload, '$.evidence.ocr') END`;
  const writeSummary = `INSERT INTO observation_summaries
    VALUES (NEW.id, NEW.asin, NEW.day, NEW.capturedAt, NEW.runId, ${summary('NEW')})
    ON CONFLICT(id) DO UPDATE SET asin=excluded.asin, day=excluded.day,
      capturedAt=excluded.capturedAt, runId=excluded.runId, payload=excluded.payload;`;
  const bumpVersion = (scope: string, where = '') => `INSERT INTO dashboard_revisions(scope, version)
    SELECT ${scope}, 1 ${where} ON CONFLICT(scope) DO UPDATE SET version=version+1;`;

  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS observation_summaries (
        id INTEGER PRIMARY KEY REFERENCES observations(id) ON DELETE CASCADE,
        asin TEXT NOT NULL, day TEXT NOT NULL, capturedAt TEXT NOT NULL, runId INTEGER, payload TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS observation_summaries_day ON observation_summaries(day, asin, capturedAt);
      CREATE INDEX IF NOT EXISTS observations_run ON observations(runId) WHERE runId IS NOT NULL;
      CREATE TABLE IF NOT EXISTS dashboard_revisions (scope TEXT PRIMARY KEY, version INTEGER NOT NULL);
      CREATE TRIGGER IF NOT EXISTS observation_summaries_insert AFTER INSERT ON observations BEGIN
        ${writeSummary}
        ${bumpVersion('NEW.day')}
      END;
      CREATE TRIGGER IF NOT EXISTS observation_summaries_update AFTER UPDATE ON observations BEGIN
        DELETE FROM observation_summaries WHERE id=OLD.id AND OLD.id<>NEW.id;
        ${writeSummary}
        ${bumpVersion('NEW.day')}
        ${bumpVersion('OLD.day', 'WHERE OLD.day<>NEW.day')}
      END;
      CREATE TRIGGER IF NOT EXISTS observation_summaries_delete AFTER DELETE ON observations BEGIN
        DELETE FROM observation_summaries WHERE id=OLD.id;
        ${bumpVersion('OLD.day')}
      END;
    `);
    for (const operation of ['INSERT', 'UPDATE', 'DELETE'] as const) {
      db.exec(`CREATE TRIGGER IF NOT EXISTS dashboard_catalog_${operation} AFTER ${operation} ON products BEGIN
        ${bumpVersion("'catalog'")}
      END;`);
    }
    if (!db.prepare("SELECT 1 FROM meta WHERE key='observation-summaries-v1'").get()) {
      db.exec(`INSERT OR IGNORE INTO observation_summaries
        SELECT o.id, o.asin, o.day, o.capturedAt, o.runId, ${summary('o')} FROM observations o;
        INSERT INTO meta VALUES ('observation-summaries-v1', 'true');`);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
