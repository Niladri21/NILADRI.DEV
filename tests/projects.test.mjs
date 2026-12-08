import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const scriptSrc = fs.readFileSync(path.join(rootDir, 'script.js'), 'utf8');

// Pull the `const P = [...]` literal out of script.js and evaluate it in isolation,
// so the test checks the real data without needing a browser DOM.
function loadProjects() {
  const start = scriptSrc.indexOf('const P = [');
  const end = scriptSrc.indexOf('\n];', start);
  assert.ok(start !== -1 && end !== -1, 'Project data array not found in script.js');
  const literal = scriptSrc.slice(start + 'const P = '.length, end + 2);
  return vm.runInNewContext(`(${literal})`);
}

const projects = loadProjects();
const byName = name => projects.find(p => p.n === name);

const REQUIRED = ['PrivacyLens', 'GreenOps', 'Focul', 'NLAMS-1', 'Udyog Sathi'];

test('PROJECTS: all five required projects exist exactly once', () => {
  for (const name of REQUIRED) {
    const matches = projects.filter(p => p.n === name);
    assert.equal(matches.length, 1, `${name} must appear exactly once`);
  }
});

test('PROJECTS: every required project is a Working Prototype, none labelled as an idea or concept', () => {
  for (const name of REQUIRED) {
    assert.equal(byName(name).s, 'Working Prototype', `${name} must be a Working Prototype`);
  }
  for (const p of projects) {
    const text = `${p.n} ${p.d} ${p.s || ''}`.toLowerCase();
    assert.equal(/\bidea\b|\bconcept\b|\bunfinished\b/.test(text), false, `${p.n} must not be labelled an idea or concept`);
  }
});

test('PROJECTS: tech stacks match the provided details', () => {
  assert.deepEqual(Array.from(byName('PrivacyLens').t), ['React', 'Vite', 'Tailwind CSS', 'Gemini API', 'Cloudflare Workers']);
  assert.deepEqual(Array.from(byName('GreenOps').t), ['React', 'Vite', 'Tailwind CSS', 'Python', 'FastAPI', 'PostgreSQL', 'NumPy', 'Pandas', 'Scikit-learn', 'AWS']);
  assert.equal(byName('GreenOps').c, 'Cloud Computing · DevOps · Sustainability');
  assert.deepEqual(Array.from(byName('Focul').t), ['Firebase']);
  assert.deepEqual(Array.from(byName('NLAMS-1').t), ['React 19', 'Vite', 'Tailwind CSS v4', 'Framer Motion', 'React Leaflet', 'Recharts']);
  assert.equal(byName('GreenOps').team, true, 'GreenOps must be marked as a team project');
  assert.match(byName('Udyog Sathi').award, /^JIS IdeaJam 2026.*3rd Place$/);
});

test('PROJECTS: only verified repositories, live URLs, and real WebP screenshots are wired', () => {
  assert.equal(byName('PrivacyLens').repo, 'https://github.com/Niladri21/PrivacyLens');
  assert.equal(byName('GreenOps').repo, 'https://github.com/Niladri21/GreenOps');
  assert.equal(byName('NLAMS-1').repo, 'https://github.com/Niladri21/NLAMS-1');
  for (const name of ['Focul', 'Udyog Sathi']) {
    assert.equal(byName(name).repo, null, `${name} has no verified repository`);
  }

  assert.equal(byName('PrivacyLens').live, 'https://niladri21.github.io/PrivacyLens/');
  assert.equal(byName('GreenOps').live, 'https://niladri21.github.io/GreenOps/');
  assert.equal(byName('Focul').live, 'https://focul-xi.vercel.app/');
  assert.equal(byName('NLAMS-1').live, 'https://niladri21.github.io/NLAMS-1/');
  assert.equal(byName('Udyog Sathi').live, 'https://coderwizavik.github.io/UdyogSathi/');
  assert.equal(byName('Smart Rider Assistance Helmet').live, null);
  assert.equal(byName('Smart Rider Assistance Helmet').img, null);

  for (const name of ['PrivacyLens', 'GreenOps', 'Focul', 'NLAMS-1', 'Udyog Sathi']) {
    const p = byName(name);
    assert.ok(p.img && p.img.endsWith('.webp'), `${name} must use an optimised WebP thumbnail`);
    assert.ok(fs.existsSync(path.join(rootDir, p.img)), `Missing thumbnail file for ${name}: ${p.img}`);
    assert.ok(Array.isArray(p.screens) && p.screens.length >= 2, `${name} should have modal screenshot captures`);
    for (const s of p.screens) {
      assert.ok(fs.existsSync(path.join(rootDir, s.src)), `Missing modal screenshot for ${name}: ${s.src}`);
    }
  }
});

test('PROJECTS: every card has a matching preview style and the counter matches the project count', () => {
  const css = fs.readFileSync(path.join(rootDir, 'styles.css'), 'utf8');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  projects.forEach((_, i) => {
    assert.ok(css.includes(`.pv${i + 1} > div`), `Missing preview style .pv${i + 1}`);
  });
  assert.ok(html.includes(`id="gc">1 / ${projects.length}<`), 'Project counter must match project count');
  assert.ok(html.includes('id="ms"') && html.includes('id="mlink"'), 'Project modal must include status and link slots');
  assert.ok(css.includes('.pstatus'), 'Working Prototype status badge style is missing');
});
