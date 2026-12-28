// F5（一部）：JSONバックアップと復元。Biblioscopeの version 付きJSONを schema 版番号付きに一般化した。
// 形式：{app: 'amadeus-writing', schema, exported, data: {cards, revisions, works, flows, proposals, asides}, deleted: {ストア名: [{id, deleted}]}}
import * as store from './store.js';
import {APP, SCHEMA, STORES, NORMALIZE, BACKUP_WARN_DAYS, migrate, now} from './schema.js';
import {isRecord, isDate, mergeRecords} from './merge.js';

export const LAST_BACKUP = 'lastBackup';
export const LAST_CHANGE = store.LAST_CHANGE;

export async function buildBackup() {
  const data = {}, deleted = {};
  const tombs = await store.getDeleted();
  for (const s of STORES) {
    data[s] = await store.getAll(s);
    deleted[s] = Object.entries(tombs[s]).map(([id, t]) => ({id, deleted: t}));
  }
  return {app: APP, schema: SCHEMA, exported: now(), data, deleted};
}

// iPadのSafari・ファイルアプリがShift_JISと誤判定しないよう先頭にBOMを付ける（Biblioscopeと同じ）
export function download(content, name, type) {
  const u = URL.createObjectURL(new Blob(['\uFEFF' + content], {type})), a = document.createElement('a');
  a.href = u; a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}
export const stamp = () => new Date().toLocaleDateString('sv-SE');

export async function exportJSON() {
  const b = await buildBackup();
  download(JSON.stringify(b, null, 2), 'amadeus-writing-' + stamp() + '.json', 'application/json;charset=utf-8');
  await store.setMeta(LAST_BACKUP, b.exported);
  return b;
}

// 読み込んだJSONを検査して、取り込み計画（件数）を作る。まだ書かない
export async function planImport(text) {
  let data = JSON.parse(text.replace(/^\uFEFF/, ''));
  if (!data || data.app !== APP || typeof data.schema !== 'number' || !data.data || typeof data.data !== 'object') throw Error('AWSのバックアップではありません');
  data = migrate(data);
  const plan = {stores: {}, bad: 0, total: 0};
  const cur = await store.getDeleted();
  for (const s of STORES) {
    const ok = [], list = v => { if (v !== undefined && !Array.isArray(v)) plan.bad++; return Array.isArray(v) ? v : []; };   // 一覧がないのは古い形式。配列でなければ壊れている
    for (const x of list(data.data[s])) {
      try { const r = NORMALIZE[s](x); if (!isRecord(r)) throw Error(); ok.push(r); } catch { plan.bad++; }
    }
    const inDel = {};
    for (const t of list(data.deleted?.[s])) if (t && typeof t.id === 'string' && isDate(t.deleted)) inDel[t.id] = t.deleted; else plan.bad++;
    const have = await store.getAll(s);
    const before = new Map(have.map(r => [r.id, r]));
    const m = mergeRecords(have, cur[s], ok, inDel);
    const after = new Map(m.records.map(r => [r.id, r]));
    let added = 0, updated = 0, blocked = 0;
    for (const r of ok) {
      if (!after.has(r.id)) { if (m.deleted[r.id]) blocked++; continue; }
      if (after.get(r.id) !== r) continue;
      before.has(r.id) ? updated++ : added++;
    }
    const removed = [...before.keys()].filter(id => !after.has(id)).length;
    plan.stores[s] = {records: ok, deleted: inDel, added, updated, removed, blocked};
    plan.total += ok.length;
  }
  return plan;
}

export async function applyImport(plan) {
  for (const [s, p] of Object.entries(plan.stores)) {
    await store.removeMany(s, p.deleted);
    await store.putMany(s, p.records);
  }
  await markChanged();
}

let onChanged = () => {};
export const whenChanged = fn => { onChanged = fn; };       // 外部への自動保存に知らせる
export const markChanged = async () => { await store.markChange(); onChanged(); };

// 最終書き出しからの経過日数で警告する
export async function backupState() {
  const last = await store.getMeta(LAST_BACKUP), changed = await store.getMeta(LAST_CHANGE);
  const days = last ? Math.floor((Date.now() - Date.parse(last)) / 86400000) : null;
  const dirty = !!changed && (!last || changed > last);
  return {last, days, warn: dirty && (last === undefined || days >= BACKUP_WARN_DAYS), dirty};
}
