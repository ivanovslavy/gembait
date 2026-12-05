#!/usr/bin/env node
/**
 * Editorial calendar gate for the weekly auto-blog (new blog method, 2026-12-05).
 *
 * The calendar is a JSON array of slots { date, kw, title, angle, page, page_path,
 * lang_kw:{en,bg,es}, source, status } — 26 slots, Mondays of even ISO weeks.
 * The live copy for this site sits next to the writer's brief:
 *   /opt/blog-agent/briefs/gembait-calendar.json
 * (master: google-search-indexing/data/editorial-calendar.json, key "gembait.com").
 *
 *   node scripts/blog-calendar.mjs check <calendar.json> [YYYY-MM-DD]
 *     exit 0  + prints the planned slot (one JSON line) whose date falls in the ISO
 *             week of the given day (default: today)
 *     exit 10 no planned slot this week (not an error: nothing to write)
 *     exit 3  calendar missing / unreadable / malformed  → the caller alerts
 *
 *   node scripts/blog-calendar.mjs mark <calendar.json> <slot-date> <slug>
 *     marks the slot published (status, published_on, slug); atomic write.
 *     exit 0 ok · exit 3 calendar broken · exit 4 slot not found
 *
 *   node scripts/blog-calendar.mjs validate <calendar.json>
 *     exit 0 ok (prints a summary) · exit 3 broken
 */
import fs from 'fs';
import path from 'path';

const [cmd, file, a1, a2] = process.argv.slice(2);
const die = (code, msg) => { console.error(`[blog-calendar] ${msg}`); process.exit(code); };
const ISO = /^\d{4}-\d{2}-\d{2}$/;

function load(f) {
  if (!f) die(3, 'no calendar path given');
  if (!fs.existsSync(f)) die(3, `calendar missing: ${f}`);
  let cal;
  try { cal = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { die(3, `calendar is not valid JSON: ${f}: ${e.message}`); }
  if (!Array.isArray(cal) || cal.length === 0) die(3, `calendar is not a non-empty array: ${f}`);
  const seen = new Set();
  cal.forEach((s, i) => {
    const where = `slot #${i + 1}`;
    if (!s || typeof s !== 'object') die(3, `${where} is not an object`);
    if (!ISO.test(s.date || '') || isNaN(Date.parse(s.date))) die(3, `${where}: bad date "${s.date}"`);
    if (seen.has(s.date)) die(3, `${where}: duplicate date ${s.date}`);
    seen.add(s.date);
    for (const k of ['kw', 'title', 'angle', 'page']) if (!s[k] || typeof s[k] !== 'string') die(3, `${where} (${s.date}): missing "${k}"`);
    if (!s.lang_kw || !['en', 'bg', 'es'].every((l) => typeof s.lang_kw[l] === 'string' && s.lang_kw[l])) die(3, `${where} (${s.date}): lang_kw needs en, bg and es`);
    if (!['planned', 'published', 'skipped'].includes(s.status || 'planned')) die(3, `${where} (${s.date}): bad status "${s.status}"`);
  });
  return cal;
}

// Monday (UTC) of the ISO week that contains day d.
function mondayOf(d) {
  const t = new Date(`${d}T00:00:00Z`);
  const dow = (t.getUTCDay() + 6) % 7; // Mon=0
  t.setUTCDate(t.getUTCDate() - dow);
  return t.toISOString().slice(0, 10);
}

const today = () => new Date().toISOString().slice(0, 10);

if (cmd === 'validate') {
  const cal = load(file);
  const planned = cal.filter((s) => (s.status || 'planned') === 'planned').length;
  console.log(`[blog-calendar] OK: ${cal.length} slots, ${planned} planned, ${cal[0].date} … ${cal[cal.length - 1].date}`);
  process.exit(0);
}

if (cmd === 'check') {
  const cal = load(file);
  const day = a1 || today();
  if (!ISO.test(day)) die(3, `bad day "${day}"`);
  const wk = mondayOf(day);
  const slot = cal.find((s) => mondayOf(s.date) === wk && (s.status || 'planned') === 'planned');
  if (!slot) {
    const done = cal.find((s) => mondayOf(s.date) === wk);
    console.error(`[blog-calendar] no planned slot in the week of ${wk}${done ? ` (slot ${done.date} is ${done.status})` : ''}`);
    process.exit(10);
  }
  process.stdout.write(JSON.stringify(slot) + '\n');
  process.exit(0);
}

if (cmd === 'mark') {
  const cal = load(file);
  if (!ISO.test(a1 || '') || !a2) die(3, 'usage: mark <calendar.json> <slot-date> <slug>');
  const slot = cal.find((s) => s.date === a1);
  if (!slot) die(4, `slot ${a1} not found`);
  slot.status = 'published';
  slot.published_on = today();
  slot.slug = a2;
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify(cal, null, 1) + '\n');
  fs.renameSync(tmp, file);
  console.log(`[blog-calendar] slot ${a1} marked published as ${a2}`);
  process.exit(0);
}

die(2, 'usage: blog-calendar.mjs check|mark|validate <calendar.json> …');
