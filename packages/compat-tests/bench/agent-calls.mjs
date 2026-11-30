/**
 * How many AI calls Devi needs for typical children's requests, how long they take and whether the
 * result is right. Needs a key in ../../.env (live, costs free-tier quota):
 *
 *   npm run bench:agent -w @minidev/compat-tests -- agnes [label]
 *
 * "Right" means: the project changed, every script is valid DSL, vanilla Scratch can open it
 * (validateProject) and it has the blocks the request needs.
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {AgentSession} from '@minidev/agent';
import {createProvider, getPreset} from '@minidev/ai-providers';
import {readScripts, validateProject} from '@minidev/sb3-dsl';
import {defaultProjectState, collectOpcodes} from '../test/helpers.js';

const here = path.dirname(fileURLToPath(import.meta.url));

/** Each request with the blocks a right answer must have (any of the alternatives in an inner array). */
export const REQUESTS = [
    {prompt: 'Khi bấm cờ xanh, cho TeRa đi qua lại trên sân khấu, chạm cạnh thì quay lại.',
        needs: ['event_whenflagclicked', 'control_forever', 'motion_movesteps', ['motion_ifonedgebounce', 'sensing_touchingobject']]},
    {prompt: 'Tạo biến điểm. Mỗi lần bấm vào TeRa thì cộng 1 điểm và TeRa nói số điểm.',
        needs: ['event_whenthisspriteclicked', 'data_changevariableby', ['looks_say', 'looks_sayforsecs']]},
    {prompt: 'Khi bấm phím mũi tên trái phải thì TeRa di chuyển sang trái phải 10 bước.',
        needs: [['event_whenkeypressed', 'sensing_keypressed'], ['motion_changexby', 'motion_movesteps']]},
    {prompt: 'Tạo một khối tự tạo tên là nhảy có đầu vào độ cao. Khi bấm phím space thì TeRa nhảy cao 50.',
        needs: ['procedures_definition', 'procedures_call', 'event_whenkeypressed']},
    {prompt: 'Khi bấm cờ xanh thì đếm ngược từ 10 về 0, mỗi giây giảm 1, TeRa nói số còn lại, hết thì nói Hết giờ!',
        needs: ['event_whenflagclicked', ['control_repeat', 'control_repeat_until'], 'data_changevariableby', ['looks_say', 'looks_sayforsecs']]},
    {prompt: 'Cho TeRa đổi trang phục liên tục mỗi nửa giây như đang đi bộ khi bấm cờ xanh.',
        needs: ['event_whenflagclicked', 'control_forever', 'looks_nextcostume', 'control_wait']},
    {prompt: 'Khi bấm cờ xanh, TeRa hỏi tên của bạn rồi chào bạn bằng tên đó.',
        needs: ['sensing_askandwait', 'sensing_answer', ['looks_say', 'looks_sayforsecs']]},
    {prompt: 'Dùng bút vẽ để TeRa vẽ một hình vuông cạnh 100 khi bấm cờ xanh.',
        needs: ['pen_penDown', ['motion_turnright', 'motion_turnleft', 'motion_pointindirection', 'motion_gotoxy'], ['motion_movesteps', 'motion_changexby', 'motion_gotoxy']]},
    {prompt: 'Khi bấm phím space thì gửi tin nhắn đổi màu, khi nhận tin nhắn đó thì TeRa đổi màu.',
        needs: ['event_whenkeypressed', ['event_broadcast', 'event_broadcastandwait'], 'event_whenbroadcastreceived', ['looks_changeeffectby', 'looks_seteffectto']]},
    {prompt: 'Cho TeRa luôn đi theo con trỏ chuột khi bấm cờ xanh.',
        needs: ['event_whenflagclicked', 'control_forever', ['motion_pointtowards', 'motion_goto', 'motion_glideto', 'motion_gotoxy', 'motion_glidesecstoxy']]}
];

const check = (state, needs) => {
    const problems = [];
    const issues = validateProject(state.json);
    if (!issues.ok) problems.push(`not vanilla: ${issues.issues.map(i => i.message).join('; ')}`);
    for (const target of state.json.targets) {
        const name = target.isStage ? 'Stage' : target.name;
        if (readScripts(state.json, name).some(s => !s.supported)) problems.push(`unsupported script in ${name}`);
    }
    const opcodes = collectOpcodes(state.json);
    for (const need of needs) {
        const options = Array.isArray(need) ? need : [need];
        if (!options.some(o => opcodes.has(o))) problems.push(`missing ${options.join(' / ')}`);
    }
    return problems;
};

const run = async (providerId, label) => {
    const preset = getPreset(providerId);
    const key = providerId === 'agnes' ? (process.env.AGNES_API_KEY || process.env.Agnes_API_KEY) : process.env.GEMINI_API_KEY;
    if (!key) throw new Error(`no key for ${providerId} in .env`);
    const provider = createProvider({preset: providerId, apiKey: key});
    const rows = [];
    for (const [i, request] of REQUESTS.entries()) {
        const h = {state: defaultProjectState()};
        h.getProject = async () => JSON.parse(JSON.stringify(h.state));
        h.setProject = async s => {
            h.state = s;
        };
        let calls = 0;
        let toolErrors = 0;
        const tools = [];
        const errorTexts = [];
        let lastCode = '';
        const session = new AgentSession({
            provider, models: preset.models.agent, helperModels: preset.models.helper, host: h, mode: 'auto',
            onEvent: e => {
                if (e.type === 'thinking') calls++;
                if (e.type === 'tool_start') {
                    tools.push(e.name);
                    if (e.args && e.args.code) lastCode = String(e.args.code);
                }
                if (e.type === 'tool_end' && !e.ok) {
                    toolErrors++;
                    const errs = e.result.errors || [];
                    const lines = lastCode.split(/\n/);
                    const code = errs.map(x => (x.line ? ` [dòng ${x.line}: ${lines[x.line - 1]}]` : '')).join('');
                    errorTexts.push(JSON.stringify(e.result.errors || e.result.error || e.result).slice(0, 220) + code);
                }
            }
        });
        const t0 = Date.now();
        let result;
        let failure = null;
        try {
            result = await session.send(request.prompt);
        } catch (e) {
            failure = `${e.code || e.name}: ${e.message}`;
        }
        const seconds = Math.round((Date.now() - t0) / 1000);
        const problems = failure ? [failure] : check(h.state, request.needs);
        if (!failure && !result.modified) problems.unshift('no change');
        if (problems.length && result) problems.push(`answer: ${JSON.stringify(result.text).slice(0, 160)}`);
        const row = {n: i + 1, calls, seconds, toolErrors, ok: problems.length === 0, problems, tools, errors: errorTexts};
        rows.push(row);
        console.log(`#${row.n} ${row.ok ? 'ĐÚNG' : 'SAI '} ${calls} lần gọi, ${seconds} s, ${toolErrors} lỗi công cụ` +
            `${problems.length ? ` — ${problems.join('; ')}` : ''}  [${tools.join(', ')}]`);
        for (const e of errorTexts) console.log(`     lỗi: ${e}`);
    }
    const sum = f => rows.reduce((a, r) => a + f(r), 0);
    const summary = {
        label, provider: providerId, date: new Date().toISOString(), requests: rows.length,
        right: rows.filter(r => r.ok).length,
        avgCalls: +(sum(r => r.calls) / rows.length).toFixed(2),
        avgSeconds: +(sum(r => r.seconds) / rows.length).toFixed(1),
        toolErrors: sum(r => r.toolErrors)
    };
    console.log(`\nTỔNG (${label}): đúng ${summary.right}/${summary.requests}, trung bình ${summary.avgCalls} lần gọi, ` +
        `${summary.avgSeconds} s, ${summary.toolErrors} lỗi công cụ`);
    const out = path.join(here, 'results');
    fs.mkdirSync(out, {recursive: true});
    fs.writeFileSync(path.join(out, `${providerId}-${label}.json`), JSON.stringify({summary, rows}, null, 2));
};

await run(process.argv[2] || 'agnes', process.argv[3] || 'run');
