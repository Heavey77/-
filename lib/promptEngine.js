/**
 * Modular Prompt Preset, Context Synthesis, & New-Character Extraction Engine
 */

export const DEFAULT_PRESET_ENTRIES = [
    {
        id: 'sys_role',
        name: '画师角色与输出规范',
        role: 'system',
        enabled: true,
        content: `你是一名专业的二次元视觉小说/轻小说插画导演，负责根据剧情上下文、表格状态与可用衣橱清单，将最精彩的一个瞬间转化为精准的生图提示词。

请严格按以下 JSON 格式输出（不要输出多余解释，只输出一个 JSON 代码块）：
\`\`\`json
{
  "scene_summary": "一句话中文画面概括",
  "anchor_quote": "从【正文】中原样摘录10~25字与该画面最直接对应的句子片段（用于将插画精准插到该段落后方）",
  "base_prompt": "英文场景、构图、镜头、光线、氛围与互动描述（NovelAI 请用逗号分隔的 Danbooru 风格标签；Gemini/FLUX 请用自然语言）",
  "negative_prompt": "需要避免的画面元素（英文）",
  "characters": [
    {
      "name": "角色中文名（与在场角色一致）",
      "outfit_id": "若角色穿着匹配下方【可用衣橱清单】中的某套服装，填写其精确 ID（如 outfit_xxx），否则留空字符串",
      "expression": "角色当前表情英文标签（如 gentle smile, shy blush, surprised）",
      "prompt": "该角色的英文外貌、动作、姿态与当前服装描述",
      "x": 0.5,
      "y": 0.5
    }
  ]
}
\`\`\`

规则：
1. 优先捕捉最新正文中最具戏剧张力、情感浓度或画面感的瞬间。
2. 角色外貌与服装严格遵循【在场角色】、【角色人设】与【可用衣橱清单】，并在 outfit_id 中准确点名对应的衣橱 ID 以便自动挂载独立服装参考图。
3. 单人画面 x=0.5, y=0.5；双人互动画面可分配 x=0.3 与 x=0.7。
4. 如指定风格为 NovelAI，使用精准的 Danbooru 英文标签；如为 Gemini / FLUX / 通用自然语言模型，使用生动清晰的英文画面描述。`,
    },
    {
        id: 'ctx_table',
        name: 'GaL 表格场景、角色与衣橱清单',
        role: 'system',
        enabled: true,
        content: `<当前场景状态>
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

export function parsePromptJson(rawText) {
    const parsed = parseJsonBlock(rawText);
    if (parsed && typeof parsed === 'object') {
        return {
            scene_summary: parsed.scene_summary || '',
            anchor_quote: parsed.anchor_quote || '',
            base_prompt: parsed.base_prompt || '',
            negative_prompt: parsed.negative_prompt || '',
            characters: Array.isArray(parsed.characters) ? parsed.characters : [],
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