#!/usr/bin/env node
/**
 * Set up the apps for a new client business in one step.
 *
 *   node scripts/new-client.mjs --name "Sharma Kirana Store" --short Sharma \
 *        --primary "#0b6e4f" --accent "#f4a300" --package in.sharmakirana.app \
 *        --project sharma-kirana --city Jaipur [--off riders,walkInQr] [--support-phone 9876543210]
 *
 *   node scripts/new-client.mjs --use sharma          # switch back to a saved client (brands/sharma.json)
 *   node scripts/new-client.mjs --list                # saved clients
 *
 * What it does: saves brands/<id>.json, copies it to brand.config.json, runs apply-brand
 * (web colours + icon, phone app name / package / icons, shared BRAND), and prints the deploy steps.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const brandsDir = path.join(root, 'brands');
fs.mkdirSync(brandsDir, { recursive: true });
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : undefined; };
const flag = (k) => args.includes(`--${k}`);
const current = JSON.parse(fs.readFileSync(path.join(root, 'brand.config.json'), 'utf8'));

// keep the current brand saved before switching
fs.writeFileSync(path.join(brandsDir, `${current.id}.json`), JSON.stringify(current, null, 2) + '\n');

if (flag('list')) {
  for (const f of fs.readdirSync(brandsDir).filter((f) => f.endsWith('.json'))) {
    const b = JSON.parse(fs.readFileSync(path.join(brandsDir, f), 'utf8'));
    console.log(`${b.id.padEnd(16)} ${b.name}  (${b.web.firebaseProject})${b.id === current.id ? '  ← current' : ''}`);
  }
  process.exit(0);
}

let brand;
if (opt('use')) {
  const p = path.join(brandsDir, `${opt('use')}.json`);
  if (!fs.existsSync(p)) throw new Error(`No saved client "${opt('use')}". Try --list.`);
  brand = JSON.parse(fs.readFileSync(p, 'utf8'));
} else {
  const name = opt('name');
  if (!name) {
    console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0]);
    process.exit(1);
  }
  const short = opt('short') ?? name.split(/\s+/)[0];
  const id = (opt('id') ?? short).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const project = opt('project') ?? id;
  const pkg = opt('package') ?? `in.${id.replace(/-/g, '')}.app`;
  const off = (opt('off') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const features = { ...current.features };
  for (const k of Object.keys(features)) features[k] = true;
  for (const k of off) {
    if (!(k in features)) throw new Error(`Unknown feature "${k}". Known: ${Object.keys(features).join(', ')}`);
    features[k] = false;
  }
  brand = {
    id,
    name,
    shortName: short,
    tagline: opt('tagline') ?? `${name} — order online or at the counter`,
    walletName: `${short} wallet`,
    city: opt('city') ?? current.city,
    colors: {
      primary: opt('primary') ?? current.colors.primary,
      primaryDark: opt('primary-dark') ?? opt('primary') ?? current.colors.primaryDark,
      accent: opt('accent') ?? current.colors.accent,
      background: opt('background') ?? current.colors.background,
    },
    app: { androidPackage: pkg, iosBundleId: opt('ios-bundle') ?? pkg, scheme: id.replace(/-/g, ''), version: '1.0.0', build: 1 },
    web: { domain: opt('domain') ?? `${project}.web.app`, firebaseProject: project },
    support: { phone: opt('support-phone') ?? null, whatsapp: opt('support-whatsapp') ?? opt('support-phone') ?? null, email: opt('support-email') ?? null },
    features,
  };
}

fs.writeFileSync(path.join(brandsDir, `${brand.id}.json`), JSON.stringify(brand, null, 2) + '\n');
fs.writeFileSync(path.join(root, 'brand.config.json'), JSON.stringify(brand, null, 2) + '\n');
execFileSync(process.execPath, [path.join(root, 'scripts/apply-brand.mjs')], { stdio: 'inherit' });

const off = Object.entries(brand.features).filter(([, v]) => !v).map(([k]) => k);
console.log(`
Client ready: ${brand.name}
  Firebase project : ${brand.web.firebaseProject}
  Website          : https://${brand.web.domain}
  Android / iOS id : ${brand.app.androidPackage} / ${brand.app.iosBundleId}
  Switched off     : ${off.length ? off.join(', ') : 'nothing — every module is on'}

Next steps (Google Cloud Shell, signed in to the client's Google account):
  1. Create the Firebase project "${brand.web.firebaseProject}" on the Blaze plan (console.firebase.google.com).
  2. git pull && bash scripts/deploy-cloudshell.sh ${brand.web.firebaseProject} <owner mobile number>
  3. Edge worker: bash scripts/deploy-edge-cloudshell.sh ${brand.web.firebaseProject}
  4. Phone apps: commit this brand, push, and the Android / iOS workflows build "${brand.name}".
  5. The owner signs in with their number on https://${brand.web.domain} and adds staff in Admin → People & roles.
`);
