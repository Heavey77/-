/**
 * Modular Prompt Preset, Context Synthesis, & New-Character Extraction Engine
 */

export const DIRECTOR_MODE_RULES = {
    normal: '【画面模式：正常剧情场景】选取本轮正文中最具戏剧张力或美感的一个定格瞬间，合理安排在场所有关键角色的站位与互动。',
    focus_user: '【画面模式：聚焦 {{user}} 主体】必须以主角（{{user}}）为第一主体与视觉中心，构图、镜头与视线焦点落在主角身上；主角的性别与外貌严格以【主角信息】和当前设定为准，不得预设或擅自更改；其他在场角色仅作为互动对象或陪衬，且 characters 数组第 1 位必须是主角。',
    solo_user: '【画面模式：仅 {{user}} 单人特写】画面中只绘制主角（{{user}}）单人，严格聚焦其神态、动作、服饰与光影氛围，characters 数组仅保留主角 1 人，忽略其他背景人物。',
};

export const DEFAULT_PRESET_ENTRIES = [
    {
        id: 'sys_role',
        name: '画师角色与输出规范',
        role: 'system',
        enabled: true,
        content: `你是一名专业的二次元视觉小说/轻小说插画导演，负责根据剧情上下文、表格状态与可用衣橱清单，将最精彩的一个「瞬时画面」转化为精准的生图提示词。

请严格按以下 JSON 格式输出（不要输出多余解释，只输出一个 JSON 代码块）：
\`\`\`json
{
  "scene_summary": "一句话中文画面概括",
  "anchor_quote": "从【正文】中原样摘录10~25字与该画面最直接对应的句子片段（用于将插画精准插到该段落后方）",
  "base_prompt": "英文场景、人物数量、构图、镜头、时间光线与氛围描述（NovelAI 用逗号分隔 Danbooru 标签；Gemini/FLUX 用自然语言）",
  "negative_prompt": "全局需要避免的画面元素（英文）",
  "characters": [
    {
      "name": "角色中文名（与在场角色或主角一致）",
      "outfit_id": "若角色穿着匹配下方【可用衣橱清单】中的某套服装，填写其精确 ID（如 outfit_xxx），否则留空字符串",
      "expression": "角色当前表情英文标签（如 gentle smile, shy blush, surprised）",
      "prompt": "该角色的英文外貌、姿势、衣物细节与 source#/target# 交互标签",
      "negative": "仅针对该角色的防串扰负面标签（英文，可留空）",
      "center": "c3",
      "x": 0.5,
      "y": 0.5
    }
  ]
}
\`\`\`

核心构图规则：
1. 【瞬时定格】只描绘某一瞬间的静态画面，禁止在同一张图中堆叠连续动作过程。
2. 【场景要素】在 base_prompt 中依次包含：人物数量构成（如 1girl, 1boy, 2girls）、时间与光线（morning/noon/sunset/night, soft lighting）、环境位置（indoors/outdoor/courtyard 等）与镜头视角（upper body, full body, from above, looking at viewer 等）。
3. 【主被动交互】多名角色存在肢体或视线互动时，优先使用 NovelAI V4/V5 原生交互标签 source#（主动方）与 target#（被动方），例如主动方写 source#hug 或 source#princess carry、source#holding hands，被动方写 target#hug 或 target#princess carry、target#holding hands。
4. 【站位坐标】使用 5×5 视觉网格估算角色中心位置（列 a~e 对应 x: 0.1/0.3/0.5/0.7/0.9，行 1~5 对应 y: 0.1/0.3/0.5/0.7/0.9；正中心 c3 为 0.5,0.5；两人左右推荐 b3/d3；尽量避开边缘防变形）。
5. 【角色防串扰负面词】在每个角色的 negative 字段中，排除与该角色当前表情/姿态冲突的词（例如角色 A 微笑、角色 B 皱眉时互排对方表情），且绝不把角色自身实际性别或外貌特征放进负面词。
6. 角色外貌与服装严格遵循【在场角色】、【角色人设】与【可用衣橱清单】，并在 outfit_id 中准确点名对应的衣橱 ID 以便自动挂载独立服装参考图。`,
    },
    {
        id: 'ctx_table',
        name: 'GaL 表格场景、角色与衣橱清单',
        role: 'system',
        enabled: true,
        content: `<导演模式>
{{导演模式}}
</导演模式>

<当前场景状态>
{{场景状态}}
</当前场景状态>

<主角信息>
{{主角信息}}
</主角信息>

<在场角色与穿搭>
{{在场角色}}
</在场角色与穿搭>

<已匹配的角色人设DNA>
{{角色人设}}
</已匹配的角色人设DNA>

<可用衣橱清单>
{{可用衣橱清单}}
</可用衣橱清单>`,
    },
    {
        id: 'ctx_story',
        name: '剧情上下文与最新正文',
        role: 'user',
        enabled: true,
        content: `<近期上下文>
{{上下文}}
</近期上下文>

<最新楼层正文>
{{正文}}
</最新楼层正文>

<目标生图模式与画风要求>
目标后端：{{目标后端}}
画风预设：{{自定义画风}}
额外要求：{{用户补充}}
</目标生图模式与画风要求>

请提取最具画面感的瞬间，直接输出 JSON 代码块。`,
    },
];

export function renderTemplate(str, vars) {
    return String(str || '').replace(/\{\{([^}]+)\}\}/g, (_, key) => {
        const k = key.trim();
        return vars[k] !== undefined && vars[k] !== null && String(vars[k]).trim() !== ''
            ? String(vars[k])
            : '（无）';
    });
}

export function buildMessagesFromEntries(entries, vars) {
    return (entries || [])
        .filter(e => e && e.enabled !== false && e.content && e.content.trim())
        .map(e => ({
            role: ['system', 'user', 'assistant'].includes(e.role) ? e.role : 'system',
            content: renderTemplate(e.content, vars),
        }));
}

export function parseJsonBlock(rawText) {
    const text = String(rawText || '').trim();
    const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const candidate = fenceMatch ? fenceMatch[1].trim() : text;
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
        try {
            return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
        } catch (err) {
            console.warn('[GalIllust] JSON parse failed:', err);
        }
    }
    return null;
}

function parseGridCenter(centerStr, fallbackX = 0.5, fallbackY = 0.5) {
    const m = String(centerStr || '').trim().toLowerCase().match(/^([a-e])([1-5])$/);
    if (!m) {
        return {
            x: Number.isFinite(Number(fallbackX)) ? Math.min(1, Math.max(0, Number(fallbackX))) : 0.5,
            y: Number.isFinite(Number(fallbackY)) ? Math.min(1, Math.max(0, Number(fallbackY))) : 0.5,
        };
    }
    const colMap = { a: 0.1, b: 0.3, c: 0.5, d: 0.7, e: 0.9 };
    const rowMap = { '1': 0.1, '2': 0.3, '3': 0.5, '4': 0.7, '5': 0.9 };
    return { x: colMap[m[1]] ?? 0.5, y: rowMap[m[2]] ?? 0.5 };
}

export function parsePromptJson(rawText) {
    const parsed = parseJsonBlock(rawText);
    if (parsed && typeof parsed === 'object') {
        const chars = Array.isArray(parsed.characters)
            ? parsed.characters.map((c) => {
                const coords = parseGridCenter(c?.center, c?.x, c?.y);
                return { ...c, x: coords.x, y: coords.y, negative: c?.negative || '' };
            })
            : [];
        return {
            scene_summary: parsed.scene_summary || '',
            anchor_quote: parsed.anchor_quote || '',
            base_prompt: parsed.base_prompt || '',
            negative_prompt: parsed.negative_prompt || '',
            characters: chars,
        };
    }
    return {
        scene_summary: '自由生成画面',
        base_prompt: String(rawText || '').replace(/```[\s\S]*?```/g, '').trim(),
        negative_prompt: '',
        characters: [],
    };
}

async function callTextLLM(context, settings, messages) {
    if (settings.llmMode === 'custom' && settings.customLlmUrl && settings.customLlmKey) {
        const endpoint = settings.customLlmUrl.replace(/\/+$/, '') + '/chat/completions';
        const resp = await fetch(endpoint, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${settings.customLlmKey}`,
            },
            body: JSON.stringify({
                model: settings.customLlmModel || 'gpt-4o-mini',
                messages,
                temperature: 0.5,
            }),
        });
        if (!resp.ok) {
            throw new Error(`自定义提示词 LLM 请求失败 (${resp.status}): ${await resp.text()}`);
        }
        const data = await resp.json();
        return data?.choices?.[0]?.message?.content || '';
    }

    const combinedPrompt = messages
        .map(m => `[${m.role.toUpperCase()}]\n${m.content}`)
        .join('\n\n');

    if (typeof context.generateRaw === 'function') {
        return await context.generateRaw({ prompt: combinedPrompt, quietToLoud: false });
    }
    if (typeof context.generateQuietPrompt === 'function') {
        return await context.generateQuietPrompt(combinedPrompt, false, false);
    }
    throw new Error('未检测到 SillyTavern 内置文本生成接口，请在设置中配置自定义提示词 LLM。');
}

export async function synthesizeScenePrompt(context, settings, vars) {
    const entries = (settings.presetEntries && settings.presetEntries.length)
        ? settings.presetEntries
        : DEFAULT_PRESET_ENTRIES;
    const messages = buildMessagesFromEntries(entries, vars);
    const rawOutput = await callTextLLM(context, settings, messages);
    return parsePromptJson(rawOutput);
}

/**
 * Scan latest story text & GaL table to detect newly introduced named characters
 * that do not exist in the Character Reference Library yet.
 */
export async function detectNewCharactersFromStory(context, settings, {
    storyText = '',
    tableText = '',
    existingNames = [],
}) {
    const messages = [
        {
            role: 'system',
            content: `你是视觉小说角色档案分析师。请阅读最新剧情正文和表格资料，找出【新出场且有明确姓名、但尚未收录在已有角色名单中】的重要角色（排除无名路人甲、群演以及已有名单里的角色）。

严格输出一个 JSON 代码块：
\`\`\`json
{
  "new_characters": [
    {
      "name": "角色正式中文名",
      "aliases": ["别名或昵称"],
      "dnaTags": "精准英文外貌与默认穿搭 Danbooru 标签（如 1girl, silver bob hair, amber eyes, black blazer, red tie）",
      "brief": "一句话中文外貌概括"
    }
  ]
}
\`\`\`
如果没有发现新出场的有名字角色，返回 {"new_characters": []}。`,
        },
        {
            role: 'user',
            content: `<已有角色库名单（不要重复提取）>
${existingNames.length ? existingNames.join('、') : '（空）'}
</已有角色库名单>

<当前 GaL 表格角色信息>
${tableText || '（无）'}
</当前 GaL 表格角色信息>

<最新剧情正文>
${storyText}
</最新剧情正文>

请提取需要新建高清立绘的新出场角色 JSON：`,
        },
    ];

    const raw = await callTextLLM(context, settings, messages);
    const parsed = parseJsonBlock(raw);
    const list = Array.isArray(parsed?.new_characters) ? parsed.new_characters : [];
    const lowerExisting = new Set(existingNames.map(n => String(n || '').trim().toLowerCase()).filter(Boolean));
    return list.filter(c => {
        const nm = String(c?.name || '').trim();
        return nm && !lowerExisting.has(nm.toLowerCase());
    });
}