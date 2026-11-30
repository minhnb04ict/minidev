/**
 * Devi's accuracy on 25 typical children's requests (live: needs a key in ../../.env, uses free-tier quota).
 *
 *   npm run bench:agent -w @minidev/compat-tests -- agnes [label] [--only 1,5,9]
 *
 * Each request is judged on three levels:
 *   1. structure: the project has the blocks the request needs;
 *   2. compatibility: every script is valid DSL and vanilla Scratch can open the project (validateProject);
 *   3. behaviour (when it can be checked without a screen): the project is run on the OFFICIAL scratch-vm,
 *      with key presses and clicks, and the result is checked (a variable, a position, what a sprite said...).
 * It also counts AI calls, seconds, refused tool calls (the model had to fix its code) and slips fixed on the fly,
 * and groups the errors so the most common mistakes show up. A report is written to bench/results/.
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {AgentSession, createVmRunner} from '@minidev/agent';
import {createProvider, getPreset} from '@minidev/ai-providers';
import {readScripts, validateProject, writeScripts} from '@minidev/sb3-dsl';
import {defaultProjectState, collectOpcodes, VanillaVM, VanillaStorage} from '../test/helpers.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const runProject = createVmRunner({VirtualMachine: VanillaVM, Storage: VanillaStorage});

// ---------- behaviour helpers ----------
const sprite = (report, name = 'TeRa') => report.sprites.find(s => s.name === name) || {};
const saidTexts = (report, name = 'TeRa') => report.said.filter(s => s.sprite === name).map(s => String(s.say || s.think || ''));
const said = (report, pattern, name) => (saidTexts(report, name).some(t => pattern.test(t)) ||
    pattern.test(String(sprite(report, name).saying || '')) ? [] : [`TeRa never said ${pattern} (said: ${JSON.stringify(saidTexts(report, name)).slice(0, 120)})`]);
/** The value of the only variable whose name matches (models choose the names). */
const variable = (report, pattern) => {
    const names = Object.keys(report.variables).filter(n => pattern.test(n));
    return names.length ? report.variables[names[0]] : undefined;
};
const near = (a, b, tolerance = 2) => Math.abs(Number(a) - Number(b)) <= tolerance;

/**
 * prompt, area, needs (blocks; inner arrays = any of), setup (scripts already in the project),
 * run (options for the test run) and expect(report, state) -> problems.
 */
export const REQUESTS = [
    // ---- Motion ----
    {area: 'Chuyển động', prompt: 'Khi bấm cờ xanh, cho TeRa đi qua lại trên sân khấu, chạm cạnh thì quay lại.',
        needs: ['event_whenflagclicked', 'control_forever', 'motion_movesteps', ['motion_ifonedgebounce', 'sensing_touchingobject']]},
    {area: 'Chuyển động', prompt: 'Khi bấm cờ xanh, đặt TeRa ở giữa sân khấu rồi lướt đến góc trên bên phải trong 2 giây.',
        needs: ['event_whenflagclicked', ['motion_glidesecstoxy', 'motion_glideto']],
        run: {seconds: 3}, expect: r => (sprite(r).x > 100 && sprite(r).y > 80 ? [] : [`TeRa ended at (${sprite(r).x}, ${sprite(r).y}), not top right`])},
    {area: 'Chuyển động', prompt: 'Cho TeRa luôn đi theo con trỏ chuột khi bấm cờ xanh.',
        needs: ['event_whenflagclicked', 'control_forever', ['motion_pointtowards', 'motion_goto', 'motion_glideto', 'motion_gotoxy', 'motion_glidesecstoxy']]},
    // ---- Events / keys ----
    {area: 'Sự kiện', prompt: 'Khi bấm phím mũi tên trái phải thì TeRa di chuyển sang trái phải 10 bước.',
        needs: [['event_whenkeypressed', 'sensing_keypressed'], ['motion_changexby', 'motion_movesteps']],
        run: {seconds: 2, actions: [{at: 0.3, key: 'right arrow'}, {at: 0.8, key: 'right arrow'}, {at: 1.3, key: 'right arrow'}]},
        expect: r => (sprite(r).x >= 20 ? [] : [`3 right-arrow presses moved TeRa to x = ${sprite(r).x}`])},
    {area: 'Sự kiện', prompt: 'Đếm số lần bấm phím space vào biến số lần, TeRa nói số lần đã bấm.',
        needs: [['event_whenkeypressed', 'sensing_keypressed'], 'data_changevariableby'],
        run: {seconds: 2, actions: [{at: 0.2, key: 'space'}, {at: 0.7, key: 'space'}, {at: 1.2, key: 'space'}]},
        expect: r => (near(variable(r, /lần|lan|count|space/i), 3, 0) ? [] : [`after 3 presses the count is ${variable(r, /lần|lan|count|space/i)}`])},
    // ---- Looks ----
    {area: 'Hiển thị', prompt: 'Khi bấm cờ xanh, TeRa nói "Xin chào!" trong 2 giây rồi nói "Mình là TeRa".',
        needs: ['event_whenflagclicked', 'looks_sayforsecs'],
        run: {seconds: 3}, expect: r => [...said(r, /Xin chào/i), ...said(r, /Mình là TeRa/i)]},
    {area: 'Hiển thị', prompt: 'Cho TeRa đổi trang phục liên tục mỗi nửa giây như đang đi bộ khi bấm cờ xanh.',
        needs: ['event_whenflagclicked', 'control_forever', ['looks_nextcostume', 'looks_switchcostumeto'], 'control_wait']},
    {area: 'Hiển thị', prompt: 'Khi bấm cờ xanh, TeRa phóng to dần từ cỡ 50 lên cỡ 150.',
        // Structure only: without a renderer the official VM does not change sizes (it clamps them with the renderer).
        needs: ['event_whenflagclicked', ['looks_changesizeby', 'looks_setsizeto'], ['control_repeat', 'control_repeat_until']]},
    {area: 'Hiển thị', prompt: 'Khi bấm vào TeRa thì TeRa mờ dần cho đến khi biến mất, rồi hiện lại rõ như cũ.',
        needs: ['event_whenthisspriteclicked', ['looks_changeeffectby', 'looks_seteffectto']]},
    // ---- Control ----
    {area: 'Điều khiển', prompt: 'Khi bấm cờ xanh thì đếm ngược từ 5 về 0, mỗi giây giảm 1, TeRa nói số còn lại, hết thì nói Hết giờ!',
        needs: ['event_whenflagclicked', ['control_repeat', 'control_repeat_until'], 'data_changevariableby'],
        run: {seconds: 8}, expect: r => said(r, /Hết giờ/i)},
    {area: 'Điều khiển', prompt: 'Khi bấm cờ xanh, đặt lại đồng hồ, chờ đến khi đồng hồ lớn hơn 3 thì TeRa nói "3 giây rồi!".',
        needs: ['sensing_resettimer', 'control_wait_until', 'sensing_timer'],
        run: {seconds: 5}, expect: r => said(r, /3 giây/i)},
    // ---- Variables / lists / operators ----
    {area: 'Biến', prompt: 'Tạo biến điểm. Mỗi lần bấm vào TeRa thì cộng 1 điểm và TeRa nói số điểm.',
        needs: ['event_whenthisspriteclicked', 'data_changevariableby', ['looks_say', 'looks_sayforsecs']],
        run: {seconds: 2, actions: [{at: 0.2, click: 'TeRa'}, {at: 0.6, click: 'TeRa'}, {at: 1.0, click: 'TeRa'}]},
        expect: r => (Number(variable(r, /điểm|diem|score/i)) >= 3 ? [] : [`after 3 clicks the score is ${variable(r, /điểm|diem|score/i)}`])},
    {area: 'Phép toán', prompt: 'Khi bấm cờ xanh, tính tổng các số từ 1 đến 10 vào biến tổng rồi TeRa nói kết quả.',
        needs: ['event_whenflagclicked', ['control_repeat', 'control_repeat_until', 'control_for_each'], 'data_changevariableby'],
        run: {seconds: 3}, expect: r => [...(near(variable(r, /tổng|tong|sum/i), 55, 0) ? [] : [`the sum is ${variable(r, /tổng|tong|sum/i)}`]), ...said(r, /55/)]},
    {area: 'Phép toán', prompt: 'Khi bấm vào TeRa, TeRa nói một số ngẫu nhiên từ 1 đến 6 như tung xúc xắc.',
        needs: ['event_whenthisspriteclicked', 'operator_random'],
        // "Xúc xắc: 4!" is right too: a number from 1 to 6 somewhere in what TeRa said.
        run: {seconds: 1.5, actions: [{at: 0.2, click: 'TeRa'}]}, expect: r => said(r, /(^|[^0-9])[1-6]([^0-9]|$)/)},
    {area: 'Phép toán', prompt: 'Khi bấm cờ xanh, đặt điểm bằng 15. Nếu điểm lớn hơn 10 thì TeRa nói "Thắng rồi!", nếu không thì nói "Cố lên!".',
        needs: ['event_whenflagclicked', 'control_if_else', 'operator_gt'],
        run: {seconds: 2}, expect: r => said(r, /Thắng rồi/i)},
    {area: 'Danh sách', prompt: 'Khi bấm cờ xanh, tạo danh sách trái cây gồm táo, cam, chuối rồi TeRa nói danh sách có mấy món.',
        needs: ['event_whenflagclicked', 'data_addtolist', 'data_lengthoflist'],
        run: {seconds: 2}, expect: r => said(r, /3/)},
    // ---- Sensing ----
    {area: 'Cảm biến', prompt: 'Khi bấm cờ xanh, TeRa hỏi tên của bạn rồi chào bạn bằng tên đó.',
        needs: ['sensing_askandwait', 'sensing_answer', ['looks_say', 'looks_sayforsecs']]},
    // ---- Clones ----
    {area: 'Nhân bản', prompt: 'Khi bấm cờ xanh, tạo 3 bản sao của TeRa, mỗi bản sao đi tới một vị trí ngẫu nhiên.',
        needs: ['control_create_clone_of', 'control_start_as_clone', ['motion_goto', 'motion_gotoxy', 'motion_glideto', 'motion_glidesecstoxy', 'motion_setx']],
        run: {seconds: 2}, expect: r => (sprite(r).clones === 3 ? [] : [`${sprite(r).clones} clones instead of 3`])},
    // ---- Messages ----
    {area: 'Tin nhắn', prompt: 'Khi bấm phím space thì gửi tin nhắn đổi màu, khi nhận tin nhắn đó thì TeRa đổi màu.',
        needs: ['event_whenkeypressed', ['event_broadcast', 'event_broadcastandwait'], 'event_whenbroadcastreceived', ['looks_changeeffectby', 'looks_seteffectto']]},
    // ---- Custom blocks ----
    {area: 'Khối tự tạo', prompt: 'Tạo một khối tự tạo tên là nhảy có đầu vào độ cao. Khi bấm phím space thì TeRa nhảy cao 50.',
        needs: ['procedures_definition', 'procedures_call', 'event_whenkeypressed']},
    {area: 'Khối tự tạo', prompt: 'Tạo khối tự tạo vẽ hình vuông có đầu vào cạnh, dùng bút vẽ một hình vuông cạnh 80 khi bấm cờ xanh.',
        needs: ['procedures_definition', 'procedures_call', 'pen_penDown']},
    // ---- Pen ----
    {area: 'Bút vẽ', prompt: 'Dùng bút vẽ để TeRa vẽ một hình vuông cạnh 100 khi bấm cờ xanh.',
        needs: ['pen_penDown', ['motion_turnright', 'motion_turnleft', 'motion_pointindirection', 'motion_gotoxy'], ['motion_movesteps', 'motion_changexby', 'motion_gotoxy']]},
    // ---- Changing the child's code ----
    {area: 'Sửa code', prompt: 'Cho TeRa đi nhanh gấp đôi.',
        setup: {sprite: 'TeRa', code: 'when flag clicked\nforever\n  move (5) steps\n  if on edge, bounce\nend'},
        needs: ['motion_movesteps'],
        expect: (r, state) => {
            const scripts = readScripts(state.json, 'TeRa');
            const problems = [];
            if (scripts.length !== 1) problems.push(`${scripts.length} scripts instead of the one changed`);
            if (!/move \(10\) steps/.test(scripts.map(s => s.text).join('\n'))) problems.push('no "move (10) steps"');
            return problems;
        }},
    // ---- New sprite ----
    {area: 'Nhân vật mới', prompt: 'Tạo nhân vật mới tên Bóng là một quả bóng màu đỏ. Khi bấm cờ xanh, Bóng rơi từ trên xuống dưới.',
        needs: [['motion_changeyby', 'motion_glidesecstoxy', 'motion_sety', 'motion_gotoxy']],
        expect: (r, state) => (state.json.targets.some(t => !t.isStage && /bóng|bong|ball/i.test(t.name)) ? [] : ['no sprite named Bóng'])},
    // ---- Stage ----
    {area: 'Sân khấu', prompt: 'Trên Sân khấu, tạo biến thời gian, khi bấm cờ xanh thì đặt về 0 rồi mỗi giây tăng thêm 1.',
        needs: ['event_whenflagclicked', 'data_changevariableby', 'control_wait'],
        run: {seconds: 3.5}, expect: r => {
            const v = Number(variable(r, /thời gian|thoi gian|time/i));
            return v >= 2 && v <= 4 ? [] : [`after 3.5 s the time is ${variable(r, /thời gian|thoi gian|time/i)}`];
        }}
];

// ---------- judging ----------
export const judge = async (request, state) => {
    const problems = [];
    const valid = validateProject(state.json);
    if (!valid.ok) problems.push(`not vanilla: ${valid.issues.map(i => i.message).join('; ')}`);
    for (const target of state.json.targets) {
        const name = target.isStage ? 'Stage' : target.name;
        if (readScripts(state.json, name).some(s => !s.supported)) problems.push(`unsupported script in ${name}`);
    }
    const opcodes = collectOpcodes(state.json);
    for (const need of request.needs) {
        const options = Array.isArray(need) ? need : [need];
        if (!options.some(o => opcodes.has(o))) problems.push(`missing ${options.join(' / ')}`);
    }
    let behaviour = null;
    if (request.expect) {
        try {
            const report = await runProject(state, request.run || {seconds: 1});
            const found = request.expect(report, state);
            behaviour = found.length === 0;
            problems.push(...found);
        } catch (e) {
            behaviour = false;
            problems.push(`run failed: ${e.message}`);
        }
    }
    return {problems, behaviour};
};

/** Groups error messages by their kind ("unknown block", "unknown reporter or variable"...). */
const errorKind = message => {
    const m = /^(in ".*?": )?(unknown [a-z ]+(?= ")|"[^"]*" is not [a-z ]+|missing [a-z ]+|unexpected "."|a dropdown|expected [a-z ]+|no [a-z ]+)/i.exec(message);
    return m ? m[2].replace(/"[^"]*"/, '"…"').trim() : message.slice(0, 40);
};

const run = async (providerId, label, only) => {
    const preset = getPreset(providerId);
    const key = providerId === 'agnes' ? (process.env.AGNES_API_KEY || process.env.Agnes_API_KEY) : process.env.GEMINI_API_KEY;
    if (!key) throw new Error(`no key for ${providerId} in .env`);
    const provider = createProvider({preset: providerId, apiKey: key});
    const rows = [];
    for (const [i, request] of REQUESTS.entries()) {
        if (only && !only.includes(i + 1)) continue;
        let start = defaultProjectState();
        if (request.setup) start = {...start, json: writeScripts(start.json, request.setup.sprite, request.setup.code).project};
        const h = {state: start};
        // structuredClone, not JSON: PNG costumes are bytes (Uint8Array), which JSON would break.
        h.getProject = async () => structuredClone(h.state);
        h.setProject = async s => {
            h.state = s;
        };
        let calls = 0;
        let refused = 0;
        let fixed = 0;
        const tools = [];
        const errors = [];
        let lastCode = '';
        const session = new AgentSession({
            provider, models: preset.models.agent, helperModels: preset.models.helper, host: h, mode: 'auto',
            run: runProject,
            onEvent: e => {
                if (e.type === 'thinking') calls++;
                if (e.type === 'tool_start') {
                    tools.push(e.name);
                    if (e.args && e.args.code) lastCode = String(e.args.code);
                }
                if (e.type === 'tool_end') {
                    if (e.result && Array.isArray(e.result.fixed)) fixed += e.result.fixed.length;
                    if (!e.ok) {
                        refused++;
                        const lines = lastCode.split(/\n/);
                        for (const err of (e.result.errors || [{message: e.result.error || 'error'}])) {
                            errors.push({kind: errorKind(String(err.message)), message: String(err.message).slice(0, 160),
                                code: err.line ? (lines[err.line - 1] || '').trim() : ''});
                        }
                    }
                }
            }
        });
        const t0 = Date.now();
        let result = null;
        let failure = null;
        try {
            result = await session.send(request.prompt);
        } catch (e) {
            failure = `${e.code || e.name}: ${e.message}`;
        }
        const seconds = Math.round((Date.now() - t0) / 1000);
        const verdict = failure ? {problems: [failure], behaviour: null} : await judge(request, h.state);
        if (!failure && !result.modified) verdict.problems.unshift('no change');
        const row = {
            n: i + 1, area: request.area, prompt: request.prompt, ok: verdict.problems.length === 0,
            behaviour: verdict.behaviour, calls, seconds, refused, fixed, tools, problems: verdict.problems, errors,
            answer: result ? String(result.text || '').slice(0, 200) : '',
            // The code Devi left, to see why a request went wrong.
            scripts: verdict.problems.length ? h.state.json.targets.map(t => {
                const name = t.isStage ? 'Stage' : t.name;
                return [`## ${name}`, ...readScripts(h.state.json, name).map(sc => sc.text)].join(String.fromCharCode(10));
            }).join(String.fromCharCode(10)) : undefined
        };
        rows.push(row);
        console.log(`#${row.n} ${row.ok ? 'ĐÚNG' : 'SAI '} [${row.area}] ${calls} lần gọi, ${seconds} s, ` +
            `${refused} lần sửa, ${fixed} lỗi vặt tự sửa${row.behaviour === null ? '' : row.behaviour ? ', hành vi đúng' : ', HÀNH VI SAI'}` +
            `${row.problems.length ? ` — ${row.problems.join('; ')}` : ''}`);
        if (row.scripts && process.env.BENCH_SHOW_CODE) console.log(row.scripts.replace(/^/gm, '      '));
    }

    // ---------- summary ----------
    const n = rows.length;
    const sum = f => rows.reduce((a, r) => a + f(r), 0);
    const checked = rows.filter(r => r.behaviour !== null);
    const kinds = {};
    for (const r of rows) for (const e of r.errors) kinds[e.kind] = (kinds[e.kind] || 0) + 1;
    const areas = {};
    for (const r of rows) {
        areas[r.area] = areas[r.area] || {right: 0, total: 0};
        areas[r.area].total++;
        if (r.ok) areas[r.area].right++;
    }
    const summary = {
        label, provider: providerId, models: preset.models.agent, date: new Date().toISOString(), requests: n,
        right: rows.filter(r => r.ok).length,
        rightPercent: Math.round(100 * rows.filter(r => r.ok).length / n),
        rightFirstTry: rows.filter(r => r.ok && r.refused === 0).length,
        behaviourChecked: checked.length, behaviourRight: checked.filter(r => r.behaviour).length,
        avgCalls: +(sum(r => r.calls) / n).toFixed(2), avgSeconds: +(sum(r => r.seconds) / n).toFixed(1),
        refused: sum(r => r.refused), fixedOnTheFly: sum(r => r.fixed),
        errorKinds: Object.entries(kinds).sort((a, b) => b[1] - a[1]), areas
    };
    console.log(`\nTỔNG (${label}, ${providerId}): đúng ${summary.right}/${n} (${summary.rightPercent}%), ` +
        `đúng ngay lần đầu ${summary.rightFirstTry}/${n}, hành vi đúng ${summary.behaviourRight}/${summary.behaviourChecked}, ` +
        `${summary.avgCalls} lần gọi, ${summary.avgSeconds} s, ${summary.refused} lần phải sửa, ${summary.fixedOnTheFly} lỗi vặt tự sửa`);
    if (summary.errorKinds.length) console.log(`Lỗi hay gặp: ${summary.errorKinds.map(([k, c]) => `${k} ×${c}`).join(', ')}`);

    const out = path.join(here, 'results');
    fs.mkdirSync(out, {recursive: true});
    fs.writeFileSync(path.join(out, `${providerId}-${label}.json`), JSON.stringify({summary, rows}, null, 2));
    const md = [
        `# Độ chính xác của Devi: ${label} (${providerId}, ${summary.date.slice(0, 10)})`, '',
        `- Đúng: **${summary.right}/${n} (${summary.rightPercent}%)**, đúng ngay lần đầu ${summary.rightFirstTry}/${n}`,
        `- Hành vi đúng khi chạy trên scratch-vm chính thức: ${summary.behaviourRight}/${summary.behaviourChecked}`,
        `- Trung bình ${summary.avgCalls} lần gọi AI, ${summary.avgSeconds} s mỗi yêu cầu`,
        `- ${summary.refused} lần code bị từ chối (AI tự sửa), ${summary.fixedOnTheFly} lỗi vặt app tự sửa`, '',
        '| # | Nhóm | Kết quả | Gọi | Giây | Sửa | Vấn đề |', '|---|---|---|---|---|---|---|',
        ...rows.map(r => `| ${r.n} | ${r.area} | ${r.ok ? '✅' : '❌'} | ${r.calls} | ${r.seconds} | ${r.refused} | ${r.problems.join('; ').replace(/\|/g, '/')} |`),
        '', '## Lỗi hay gặp', ...summary.errorKinds.map(([k, c]) => `- ${k}: ${c}`),
        '', '## Ví dụ lỗi', ...rows.flatMap(r => r.errors.slice(0, 2).map(e => `- #${r.n}: \`${e.code}\` → ${e.message}`))
    ];
    fs.writeFileSync(path.join(out, `${providerId}-${label}.md`), md.join('\n'));
    return summary;
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const args = process.argv.slice(2);
    const onlyIndex = args.indexOf('--only');
    const only = onlyIndex >= 0 ? args[onlyIndex + 1].split(',').map(Number) : null;
    const positional = args.filter((a, i) => !a.startsWith('--') && (onlyIndex < 0 || i !== onlyIndex + 1));
    await run(positional[0] || 'agnes', positional[1] || 'run', only);
}
