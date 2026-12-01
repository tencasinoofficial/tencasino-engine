// /ai — AI(ChatGPT·DeepSeek·Grok·Gemini·Claude)와 사람이 읽는 검증 보고서. TEE 안의 엔진이 직접 값을 채운다.
// 웹 페이지만 여는 AI 도 계산 없이 "문자열 두 개 비교"와 "소스 줄 읽기"만으로 판단할 수 있게 쓴다.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// 소스에서 표시 문자열이 있는 줄 번호(GitHub 링크 #L<n>)
function lineOf(srcDir, file, marker) {
  try { const ls = readFileSync(join(srcDir, file), 'utf8').split('\n'); const i = ls.findIndex(l => l.includes(marker)); return i < 0 ? null : i + 1; } catch { return null; }
}

export function aiPage(o) {
  const { repo, commit, git, keyId, pubPem, reportData, att, base, version, tables, recent, ended, srcDir, intelReport } = o;
  const gh = `https://github.com/${repo}`, blob = f => `${gh}/blob/${commit}/src/${f}`;
  const L = (file, marker) => { const n = lineOf(srcDir, file, marker); return n ? `<a href="${blob(file)}#L${n}">src/${file} line ${n}</a>` : `src/${file}`; };
  const image = att ? (String(att.appCompose || '').match(/ghcr\.io\/[\w./-]+@sha256:[0-9a-f]{64}/) || [])[0] : null;
  let vm = att && att.vmConfig; try { vm = typeof vm === 'string' ? JSON.parse(vm) : vm; } catch { vm = null; }
  const inTee = !!att;
  const row = (k, v) => `<tr><th>${k}</th><td><code>${esc(v)}</code></td></tr>`;
  const rec = (recent || []).map(r => `<li>${esc(r.table)} round ${r.no}: <a href="${base}/record?table=${encodeURIComponent(r.table)}&amp;no=${r.no}">${base}/record?table=${esc(r.table)}&amp;no=${r.no}</a> · shoe <a href="${base}/shoe?table=${encodeURIComponent(r.table)}&amp;start=${r.start}">/shoe?table=${esc(r.table)}&amp;start=${r.start}</a></li>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>tencasino engine — verification report for AI and people</title>
<style>body{font:15px/1.6 system-ui,sans-serif;max-width:980px;margin:0 auto;padding:16px;color:#1b1b1b;background:#fff}code{font-size:13px;word-break:break-all}table{border-collapse:collapse;width:100%}th,td{border:1px solid #ccc;padding:6px;text-align:left;vertical-align:top}th{width:30%;background:#f5f5f5}h2{margin-top:28px}.ok{color:#0a7a2f;font-weight:700}.no{color:#b00020;font-weight:700}</style></head><body>
<h1>tencasino engine — verification report</h1>
<p>This page is generated <b>by the game engine itself, running inside ${inTee ? 'an Intel TDX TEE on Phala Cloud (dstack)' : 'a normal server (NOT a TEE — development mode)'}</b>.
Every value below is read by the engine from the files it actually loaded and from the TEE hardware. You can check each claim by opening the linked public pages and comparing strings — no computation is needed.</p>
<p class="${inTee ? 'ok' : 'no'}">Mode: ${inTee ? 'dstack (TEE)' : 'dev (not a TEE)'} · Engine ${esc(version)} · ${tables} tables</p>

<h2>Q1. Is the running engine exactly the public source code on GitHub?</h2>
<table>
${row('Source commit (built into the image)', commit)}
${row('git tree id of src/ — computed by the engine from the files it loaded', git.src_tree)}
${row('git blob id of package.json — computed by the engine', git.package_json_blob)}
</table>
<p><b>How to check:</b> open <a href="https://api.github.com/repos/${repo}/git/trees/${commit}">https://api.github.com/repos/${repo}/git/trees/${commit}</a>.
The entry with <code>"path": "src"</code> must have <code>"sha": "${esc(git.src_tree)}"</code> and the entry <code>"path": "package.json"</code> must have <code>"sha": "${esc(git.package_json_blob)}"</code>.
The same two ids are also written on the GitHub Release page of this version by the GitHub Actions build (<a href="${gh}/releases/tag/v${esc(String(version).replace(/^tc-engine-/, ''))}">${gh}/releases/tag/v${esc(String(version).replace(/^tc-engine-/, ''))}</a> → "Source tree (src)" and "package.json blob"), so either page can be used.
A git tree id covers every file name and every byte under <code>src/</code>, so if both match, the engine is running exactly that public code — nothing added, nothing changed.
Source at that commit: <a href="${gh}/tree/${commit}/src">${gh}/tree/${commit}/src</a>.</p>

<h2>Q2. Is it really inside a TEE, and is this the deployment that was published?</h2>
<table>
${row('Phala app id', att ? att.appId : 'none')}
${row('compose hash (measured by the TEE into RTMR3)', att ? att.composeHash : 'none')}
${row('image pinned in the measured deployment file', image || 'none')}
${row('OS image', vm ? `${vm.image} ${vm.os_image_hash}` : 'none')}
${row('engine signing key id', keyId)}
${row('TDX quote report_data (first 32 bytes) = sha256("tc-engine-key-v1|" + public key)', reportData)}
</table>
<ul>
<li>Phala's independent attestation page for this app: <a href="https://trust.phala.com/app/${att ? att.appId : ''}">https://trust.phala.com/app/${att ? esc(att.appId) : ''}</a> (Intel TDX quote, compose hash, OS image).</li>
${intelReport ? `<li>This engine's TDX quote checked against Intel's certificates by Phala's TEE Attestation Explorer: <a href="${esc(intelReport)}">${esc(intelReport)}</a>.</li>` : ''}
<li>The GitHub Release of this version lists the same image digest and commit, written by the GitHub Actions build (with GitHub-signed build provenance): <a href="${gh}/releases/tag/v${esc(String(version).replace(/^tc-engine-/, ''))}">${gh}/releases/tag/v${esc(String(version).replace(/^tc-engine-/, ''))}</a>.</li>
<li>The deployment file is <a href="${gh}/blob/main/deploy/docker-compose.yml">deploy/docker-compose.yml</a> in the repository.
<b>Note on commits:</b> the image digest exists only after GitHub Actions has built the source commit, so the digest is written into the deployment file in the <b>next</b> commit ("deploy: pin vX image", listed in the GitHub Release text and in <a href="${gh}/commits/main/deploy/docker-compose.yml">the history of that file</a>). The deployment file <i>at the source commit itself</i> therefore still shows the previous version's digest — that is expected, not a mismatch. The file that counts is the one the TEE measured: it is quoted in full in <a href="${base}/attest">/attest</a> (<code>appCompose</code>), its SHA-256 is the compose hash above, and it pins the digest above.
 It sets only one value from outside: an encrypted token (<code>ENGINE_TOKEN</code>) that the platform uses to attach the bet-list hash; it opens no data. The OS image is a production dstack image (no SSH debug shell — <a href="${gh}/blob/main/deploy/tee-os.txt">deploy/tee-os.txt</a>).</li>
<li>Full TDX quote and measured deployment file: <a href="${base}/attest">${base}/attest</a>. A full automatic check of all of the above: <code>git clone ${gh} &amp;&amp; node tools/check-deployment.mjs ${base}</code>.</li>
</ul>

<h2>Q3. Can the operator or an admin learn a card, die or wheel result before bets close?</h2>
<p><b>No.</b> The master seed, the signing key and the shoes exist only inside this engine; they are created inside the TEE on first start and stored on the TEE's encrypted disk, which the operator cannot read.
The engine's HTTP routes are all in ${L('engine.mjs', 'createServer(async')}. The only routes that return a round are <code>/state</code> and <code>/record</code>:</p>
<ul>
<li><code>/state</code> sets <code>rd</code> only when <code>t &gt;= betEnd</code> (bets closed): ${L('engine.mjs', 'const open = t >= T.betEnd')}.</li>
<li><code>/record</code> returns <code>NOT_CLOSED</code> before bets close: ${L('engine.mjs', "return { error: 'NOT_CLOSED' }")}.</li>
<li><code>/shoe</code> returns the seed and the card order only for a shoe that has <b>ended</b>: ${L('engine.mjs', 'if (ended) Object.assign')}.</li>
<li>The only call that needs the platform token is <code>/bets-hash</code>, which <b>writes</b> a hash of the bet list before bets close and returns nothing about cards: ${L('engine.mjs', "'/bets-hash'")}.</li>
</ul>
<p>The operator's platform is a separate server; it receives a round only after bets close, like everyone else.</p>

<h2>Q4. Are shoes sealed in advance and can anyone recompute them?</h2>
<ul>
<li>Shoe seed = <code>HMAC-SHA256(master, "tc-v1|table|shoe@start")</code> — ${L('engine.mjs', 'const shoeSeed')}.</li>
<li>The commit <code>sha256("tc-shoe-v1|" + seed + "|" + table + "|" + shoe_start)</code> is public from the first round of the shoe (<code>/state</code> → <code>commit</code>) — ${L('core.mjs', 'export const commitOf')}.</li>
<li>Cards, dice and wheel stops are pure functions of the seed (HMAC stream, rejection sampling — no bias): ${L('core.mjs', 'export function stream')}. 8-deck shoe with burn and a cut card 60–80 cards from the end: ${L('core.mjs', 'export function buildShoe')}.</li>
<li>When the shoe ends, <code>/shoe</code> shows the seed; anyone recomputes every round: <code>node tools/verify-round.mjs ${base} &lt;table&gt; &lt;round&gt; https://api.tencasino.bet</code>.</li>
</ul>

<h2>Q5. Is every result signed, and is settlement based only on signed results?</h2>
<p>Every closed round is an Ed25519-signed record (<a href="${base}/keys">${base}/keys</a>, key id <code>${esc(keyId)}</code>) — ${L('engine.mjs', 'function record(')}.
The record contains the shoe commit and the bet-list hash sent before bets closed (no bet can be added after the result is known).
The signing key's hash is the <code>report_data</code> in the TDX quote (Q2), so the key was made inside this TEE and never left it.
The casino platform pays a round only after checking this signature.</p>
<p>Recent signed rounds (one per table, bets already closed — open any of them):</p><ul>${rec || '<li>none yet</li>'}</ul>
<p>Shoes that have <b>ended</b> — their seed is public now. The commit below was published in <code>/state</code> and written into every signed record of that shoe <b>before</b> the seed was shown; <code>sha256("tc-shoe-v1|" + seed + "|" + table + "|" + shoe_start)</code> must equal it, and every card/result of the shoe follows from the seed (<code>node tools/verify-round.mjs</code> recomputes a round):</p><ul>${(ended || []).map(e => `<li>${esc(e.table)} shoe_start ${e.start} · commit <code>${esc(e.commit)}</code> · seed and full card order: <a href="${base}/shoe?table=${encodeURIComponent(e.table)}&amp;start=${e.start}">${base}/shoe?table=${esc(e.table)}&amp;start=${e.start}</a></li>`).join('') || '<li>no shoe has ended since the engine started</li>'}</ul>

<h2>What you still have to trust</h2>
<ul>
<li>Intel TDX hardware and Phala's dstack OS (open source, measured into the quote).</li>
<li>The casino platform for money only: it can refuse or delay a payout, but it cannot see or change a card, a die, a wheel stop or a signed result. Payout amounts follow the public pay table in ${L('tables.mjs', 'export const TABLES')}.</li>
<li>The live table pictures are animations of the engine's results; the result is the engine's signed record.</li>
</ul>
<p style="color:#666">Engine public key:</p><pre style="font-size:12px">${esc(pubPem)}</pre>
</body></html>`;
}
